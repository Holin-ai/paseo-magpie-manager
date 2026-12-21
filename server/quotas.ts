import { createHash } from "node:crypto";
import { catalog, headers, validateURL } from "./catalog.ts";
import { deadline } from "./deadline.ts";
import { load, pathFor, save, type Row } from "./runtime.ts";

const ttl = 60_000;
const probeHit = 24 * 60 * 60_000;
const probeMiss = 6 * 60 * 60_000;
const probeDown = 5 * 60_000;
const cache = new Map<string, { at: number; row: Row }>();
let pending = Promise.resolve();

const sub2APIKeyUsage = "/v1/usage";
const newAPIKeyUsage = "/api/usage/token";
const newAPIUserSelf = "/api/user/self";
const newAPIKeyPath = "$data.total_available / 500000";
const newAPIQuotaPath = "$data.quota / 500000";
const newAPIUserQuotaPath = "$data.user_quota.total_available / 500000";
const newAPIUserSumPath =
  "($data.user_quota.total_available + $data.user_quota.subscription_available) / 500000";
const newAPIUserSubPath = "$data.user_quota.subscription_available / 500000";

const noProbeHosts = new Set([
  "opencode.ai",
  "api.cline.bot",
  "api.synthetic.new",
]);
const vendorHosts = new Set([
  "api.deepseek.com",
  "api.moonshot.cn",
  "api.moonshot.ai",
  "openrouter.ai",
  "ai-gateway.vercel.sh",
  "api.siliconflow.cn",
  "api.siliconflow.com",
  "api.stepfun.com",
  "api.stepfun.ai",
  "api.commandcode.ai",
  "api-inference.modelscope.cn",
  "api-inference.modelscope.ai",
  "ollama.com",
  "api.xiaomimimo.com",
  "aihubmix.com",
  "api.minimaxi.com",
  "api.minimax.cn",
  "open.bigmodel.cn",
  "api.z.ai",
  "api.anthropic.com",
  "api.openai.com",
]);

type ProbeSaved = { url?: string; until: string };
type Source = {
  url: string;
  read: (raw: unknown) => { amount: number; display: string | number };
  custom?: boolean;
};

function serial<T>(work: () => Promise<T>) {
  const result = pending.then(work, work);
  pending = result.then(
    () => {},
    () => {},
  );
  return result;
}

function number(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value)))
    return Number(value);
  return undefined;
}

function hostnameOf(raw: unknown) {
  if (typeof raw !== "string" || !raw) return "";
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function originOf(raw: unknown) {
  if (typeof raw !== "string" || !raw) return "";
  try {
    const url = new URL(raw);
    if (!["https:", "http:"].includes(url.protocol) || !url.host) return "";
    return url.protocol + "//" + url.host.toLowerCase();
  } catch {
    return "";
  }
}

function bases(p: Row) {
  return [p.chat, p.responses, p.anthropic, p.gemini, p.decide].filter(
    (item) => typeof item === "string" && item,
  ) as string[];
}

function hosts(p: Row) {
  return bases(p).map(hostnameOf).filter(Boolean);
}

function isLoopback(host: string) {
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".localhost")
  );
}

export function formatBalance(amount: number, currency = "") {
  const value = amount.toFixed(2);
  if (currency === "CNY" || currency === "¥") return "¥" + value;
  if (currency === "USD" || currency === "$") return "$" + value;
  return currency ? value + " " + currency : value;
}

function money(amount: number, sign: string) {
  return { amount, display: formatBalance(amount, sign) };
}

function walk(raw: unknown, path: string) {
  let value: any = raw;
  for (const part of path.split(".").filter(Boolean)) {
    if (value == null) return undefined;
    value = /^\d+$/.test(part) ? value[Number(part)] : value[part];
  }
  return value;
}

export function parseDeepSeekBalance(raw: unknown) {
  const data = raw && typeof raw === "object" ? (raw as Row) : {};
  const infos = Array.isArray(data.balance_infos) ? data.balance_infos : [];
  const amounts = infos
    .map((item: Row) => ({
      currency: String(item?.currency || "").toUpperCase(),
      amount: number(item?.total_balance),
    }))
    .filter((item) => item.amount != null) as {
    currency: string;
    amount: number;
  }[];
  if (!amounts.length) throw Error("未找到余额数值");
  amounts.sort((a, b) => {
    if (a.amount > 0 !== b.amount > 0) return a.amount > 0 ? -1 : 1;
    return a.currency.localeCompare(b.currency);
  });
  const pick =
    amounts.find((item) => item.currency === "CNY" && item.amount > 0) ??
    amounts.find((item) => item.amount > 0) ??
    amounts[0];
  return {
    amount: pick.amount,
    currency: pick.currency || "CNY",
    display: amounts
      .map((item) => formatBalance(item.amount, item.currency || "CNY"))
      .join(" · "),
  };
}

function tokenize(expr: string) {
  const tokens: string[] = [];
  const text = expr.trim();
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if ("()+-*/".includes(ch)) {
      tokens.push(ch);
      i += 1;
      continue;
    }
    if (ch === "$" || ch === "¥") {
      tokens.push(ch);
      i += 1;
      continue;
    }
    const match = text.slice(i).match(/^[A-Za-z_][\w.]*|^\d+(?:\.\d+)?/);
    if (!match) throw Error("余额字段无法解析");
    tokens.push(match[0]);
    i += match[0].length;
  }
  return tokens;
}

export function readBalanceExpr(raw: unknown, path: string) {
  const tokens = tokenize(path);
  let i = 0;
  let sign = "";
  const peek = () => tokens[i];
  const take = () => tokens[i++];
  const parseExpr = (): number => {
    let value = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = take();
      const right = parseTerm();
      value = op === "+" ? value + right : value - right;
    }
    return value;
  };
  const parseTerm = (): number => {
    let value = parseFactor();
    while (peek() === "*" || peek() === "/") {
      const op = take();
      const right = parseFactor();
      value = op === "*" ? value * right : value / right;
    }
    return value;
  };
  const parseFactor = (): number => {
    if (peek() === "$" || peek() === "¥") {
      sign = take()!;
      return parseFactor();
    }
    if (peek() === "(") {
      take();
      const value = parseExpr();
      if (take() !== ")") throw Error("余额字段无法解析");
      return value;
    }
    if (peek() === "-") {
      take();
      return -parseFactor();
    }
    const token = take();
    if (!token) throw Error("未找到余额数值");
    if (/^\d/.test(token)) return Number(token);
    const value = number(walk(raw, token));
    if (value == null) throw Error("未找到余额数值");
    return value;
  };
  const amount = parseExpr();
  if (i !== tokens.length || !Number.isFinite(amount))
    throw Error("未找到余额数值");
  return { amount, display: sign ? formatBalance(amount, sign) : amount };
}

function defaultPath(url: string) {
  const path = new URL(url).pathname.replace(/\/+$/, "");
  if (path.endsWith(newAPIUserSelf)) return newAPIQuotaPath;
  if (path.endsWith(newAPIKeyUsage)) return newAPIKeyPath;
  if (path.endsWith("/api/v1/user/profile")) return "$data.balance";
  if (path.endsWith(sub2APIKeyUsage)) return "$remaining";
  if (path.endsWith("/dashboard/billing/credit_grants")) return "$total_available";
  return "";
}

function newAPIField(raw: unknown) {
  const data = raw && typeof raw === "object" ? (raw as Row).data : undefined;
  if (!data || typeof data !== "object" || !(data as Row).unlimited_quota)
    return newAPIKeyPath;
  const quota = (data as Row).user_quota;
  if (quota && typeof quota === "object") {
    const wallet = number((quota as Row).total_available) != null;
    const plan = number((quota as Row).subscription_available) != null;
    if (wallet && plan) return newAPIUserSumPath;
    if (wallet) return newAPIUserQuotaPath;
    if (plan) return newAPIUserSubPath;
  }
  throw Error("此密钥没有独立额度，中转未向该密钥报告账户余额");
}

function readByPath(raw: unknown, path: string) {
  if (!path) {
    const value = number(raw);
    if (value == null) throw Error("未找到余额数值");
    return { amount: value, display: value };
  }
  return readBalanceExpr(raw, path);
}

function vendorSource(p: Row): Source | undefined {
  const hostList = hosts(p);
  if (
    hostList.some((host) => host === "open.bigmodel.cn" || host === "api.z.ai") &&
    !bases(p).some((base) => base.includes("/api/coding/"))
  ) {
    const host = hostList.find(
      (item) => item === "open.bigmodel.cn" || item === "api.z.ai",
    )!;
    const sign = host === "api.z.ai" ? "$" : "¥";
    return {
      url: "https://" + host + "/api/biz/account/query-customer-account-report",
      read: (raw) => {
        const data = raw && typeof raw === "object" ? (raw as Row).data : undefined;
        const amount = number(
          data && typeof data === "object"
            ? (data as Row).availableBalance
            : undefined,
        );
        if (amount == null) throw Error("未找到余额数值");
        return money(amount, sign);
      },
    };
  }
  for (const host of hostList) {
    if (host === "api.deepseek.com")
      return {
        url: "https://api.deepseek.com/user/balance",
        read: (raw) => {
          const parsed = parseDeepSeekBalance(raw);
          return { amount: parsed.amount, display: parsed.display };
        },
      };
    if (host === "api.moonshot.cn" || host === "api.moonshot.ai")
      return {
        url: "https://" + host + "/v1/users/me/balance",
        read: (raw) => {
          const amount = number(
            raw && typeof raw === "object"
              ? ((raw as Row).data as Row | undefined)?.available_balance
              : undefined,
          );
          if (amount == null) throw Error("未找到余额数值");
          return money(amount, host.endsWith(".cn") ? "¥" : "$");
        },
      };
    if (host === "openrouter.ai")
      return {
        url: "https://openrouter.ai/api/v1/credits",
        read: (raw) => {
          const data =
            raw && typeof raw === "object" ? ((raw as Row).data as Row) : {};
          const credits = number(data?.total_credits);
          if (credits == null) throw Error("未找到余额数值");
          return money(credits - (number(data?.total_usage) ?? 0), "$");
        },
      };
    if (host === "ai-gateway.vercel.sh")
      return {
        url: "https://ai-gateway.vercel.sh/v1/credits",
        read: (raw) => {
          const amount = number(
            raw && typeof raw === "object" ? (raw as Row).balance : undefined,
          );
          if (amount == null) throw Error("未找到余额数值");
          return money(amount, "$");
        },
      };
    if (host === "api.siliconflow.cn" || host === "api.siliconflow.com")
      return {
        url: "https://" + host + "/v1/user/info",
        read: (raw) => {
          const amount = number(
            raw && typeof raw === "object"
              ? ((raw as Row).data as Row | undefined)?.totalBalance
              : undefined,
          );
          if (amount == null) throw Error("未找到余额数值");
          return money(amount, host.endsWith(".cn") ? "¥" : "$");
        },
      };
    if (host === "api.stepfun.com" || host === "api.stepfun.ai")
      return {
        url: "https://" + host + "/v1/accounts",
        read: (raw) => {
          const amount = number(
            raw && typeof raw === "object" ? (raw as Row).balance : undefined,
          );
          if (amount == null) throw Error("未找到余额数值");
          return money(amount, host.endsWith(".com") ? "¥" : "$");
        },
      };
    if (host === "api.xiaomimimo.com")
      return {
        url: "https://api.xiaomimimo.com/v1/platform/balance",
        read: (raw) => {
          const infos =
            raw && typeof raw === "object" && Array.isArray((raw as Row).balance_infos)
              ? ((raw as Row).balance_infos as Row[])
              : [];
          const pick =
            infos.find((item) => item.currency === "CNY") ?? infos[0];
          const amount = number(pick?.total_available);
          if (amount == null) throw Error("未找到余额数值");
          return money(amount, String(pick?.currency || "CNY"));
        },
      };
    if (host === "api.minimaxi.com" || host === "api.minimax.cn") {
      if (!String(p.key || "").startsWith("sk-api-")) continue;
      return {
        url: "https://api.minimax.cn/account/query_balance",
        read: (raw) => {
          const data = raw && typeof raw === "object" ? (raw as Row) : {};
          const code = (data.base_resp as Row | undefined)?.status_code;
          if (code != null && Number(code) !== 0)
            throw Error("余额查询失败");
          const amount = number(data.available_amount);
          if (amount == null) throw Error("未找到余额数值");
          return money(amount, "¥");
        },
      };
    }
    if (host === "api-inference.modelscope.cn" || host === "api-inference.modelscope.ai")
      return {
        url:
          host.endsWith(".cn")
            ? "https://modelscope.cn/openapi/v1/magicubes/balance"
            : "https://modelscope.ai/openapi/v1/magicubes/balance",
        read: (raw) => {
          const amount = number(
            raw && typeof raw === "object"
              ? ((raw as Row).data as Row | undefined)?.available_balance
              : undefined,
          );
          if (amount == null) throw Error("未找到余额数值");
          return {
            amount,
            display: amount + (host.endsWith(".cn") ? " 魔粒" : " Magicubes"),
          };
        },
      };
    if (host === "aihubmix.com")
      return {
        url: p.balanceToken
          ? "https://aihubmix.com/api/user/self"
          : "https://aihubmix.com/dashboard/billing/remain",
        read: (raw) => {
          if (p.balanceToken) {
            const amount = number(
              raw && typeof raw === "object"
                ? ((raw as Row).data as Row | undefined)?.quota
                : undefined,
            );
            if (amount == null) throw Error("未找到余额数值");
            return money(amount / 500000, "$");
          }
          const amount = number(
            raw && typeof raw === "object" ? (raw as Row).total_usage : undefined,
          );
          if (amount == null) throw Error("未找到余额数值");
          return money(amount, "$");
        },
      };
    if (host === "ollama.com")
      return {
        url: "https://ollama.com/api/balance",
        read: (raw) => readByPath(raw, "$balance"),
      };
    if (host === "api.commandcode.ai")
      return {
        url: "https://api.commandcode.ai/alpha/billing/credits",
        read: (raw) => {
          const credits =
            raw && typeof raw === "object"
              ? ((raw as Row).credits as Row | undefined) ?? (raw as Row)
              : {};
          const amount =
            number(credits.remaining) ??
            number(credits.available) ??
            number(credits.balance);
          if (amount == null) throw Error("未找到余额数值");
          return money(amount, "$");
        },
      };
  }
  return undefined;
}

function probeOrigins(p: Row) {
  const allowLocal = process.env.MAGPIE_TS_PROBE_LOCAL === "1";
  const out: string[] = [];
  for (const base of bases(p)) {
    const host = hostnameOf(base);
    const origin = originOf(base);
    if (!origin || !host) continue;
    if (!allowLocal && isLoopback(host)) continue;
    if (noProbeHosts.has(host) || vendorHosts.has(host)) continue;
    if (!out.includes(origin)) out.push(origin);
  }
  return out;
}

export function probesBalance(p: Row) {
  return !!(
    p.key &&
    !String(p.balanceURL || "").trim() &&
    !vendorSource(p) &&
    probeOrigins(p).length
  );
}

function probeKey(p: Row) {
  return (
    probeOrigins(p).join(" ") +
    " " +
    createHash("sha256")
      .update("probe " + String(p.key || ""))
      .digest("hex")
      .slice(0, 16)
  );
}

async function loadProbes() {
  return load<Record<string, ProbeSaved>>(pathFor("balance-probes"), {});
}

async function saveProbe(key: string, url: string, wait: number) {
  const saved = await loadProbes();
  const now = Date.now();
  for (const [id, item] of Object.entries(saved))
    if (Date.parse(item.until) <= now) delete saved[id];
  saved[key] = { url: url || undefined, until: new Date(now + wait).toISOString() };
  await save(pathFor("balance-probes"), saved);
}

async function askProbe(p: Row, url: string) {
  try {
    const response = await fetch(url, {
      headers: { ...headers({ key: p.key }, "chat"), accept: "application/json" },
      redirect: "error",
      signal: deadline(8000),
    });
    if (response.status !== 200) return { ok: false, code: response.status };
    const raw = await response.json();
    const path =
      new URL(url).pathname.replace(/\/+$/, "").endsWith(newAPIKeyUsage)
        ? newAPIField(raw)
        : defaultPath(url);
    readByPath(raw, path);
    return { ok: true, code: 200 };
  } catch {
    return { ok: false, code: 0 };
  }
}

async function probeBalance(p: Row, force: boolean) {
  const key = probeKey(p);
  const saved = (await loadProbes())[key];
  if (!force && saved && Date.parse(saved.until) > Date.now())
    return saved.url || "";
  let found = "";
  let reached = false;
  for (const origin of probeOrigins(p)) {
    for (const path of [sub2APIKeyUsage, newAPIKeyUsage]) {
      const result = await askProbe(p, origin + path);
      reached = reached || result.code !== 0;
      if (result.ok) {
        found = origin + path;
        break;
      }
    }
    if (found) break;
  }
  await saveProbe(key, found, found ? probeHit : reached ? probeMiss : probeDown);
  return found;
}

function origin(url: string) {
  return new URL(validateURL(url)).origin;
}

async function readJSON(
  url: string,
  key: string,
  method = "GET",
  timeout = 15000,
) {
  const response = await fetch(url, {
    method: method === "POST" ? "POST" : "GET",
    headers: { ...headers({ key }, "chat"), accept: "application/json" },
    redirect: "error",
    signal: deadline(timeout),
  });
  if (!response.ok) throw Error("余额查询失败 HTTP " + response.status);
  return response.json();
}

function stamp(p: Row, amount: number, display: string | number) {
  const time = new Date().toISOString();
  return {
    name: p.name,
    provider: p.id,
    balance: display,
    amount,
    time,
    readAt: time,
    windows: [],
  };
}

function cached(p: Row, error?: string) {
  if (p.lastBalance == null && p.lastBalanceDisplay == null) return null;
  const amount = Number(p.lastBalance);
  const display =
    p.lastBalanceDisplay != null && p.lastBalanceDisplay !== ""
      ? p.lastBalanceDisplay
      : Number.isFinite(amount)
        ? p.lastBalance
        : "—";
  return {
    name: p.name,
    provider: p.id,
    balance: display,
    amount: Number.isFinite(amount) ? amount : undefined,
    time: p.balanceTime,
    readAt: p.balanceTime,
    windows: [],
    ...(error ? { error } : {}),
  };
}

async function resolveSource(p: Row, force: boolean): Promise<Source | undefined> {
  if (p.balanceURL) {
    const url = validateURL(p.balanceURL);
    if (!p.balanceToken && p[p.baseAPI] && origin(url) !== origin(p[p.baseAPI]))
      throw Error("不同主机的余额接口需要独立令牌");
    return {
      url,
      custom: true,
      read: (raw) => {
        const path = String(p.balancePath || defaultPath(url) || "");
        if (
          !p.balancePath &&
          new URL(url).pathname.replace(/\/+$/, "").endsWith(newAPIKeyUsage)
        )
          return readByPath(raw, newAPIField(raw));
        return readByPath(raw, path);
      },
    };
  }
  const vendor = vendorSource(p);
  if (vendor) return vendor;
  if (!probesBalance(p)) return undefined;
  const found = await probeBalance(p, force);
  if (!found) return undefined;
  return {
    url: found,
    read: (raw) => {
      const path = new URL(found).pathname.replace(/\/+$/, "").endsWith(newAPIKeyUsage)
        ? newAPIField(raw)
        : defaultPath(found);
      return readByPath(raw, path);
    },
  };
}

export async function queryProviderBalance(p: Row, force = false) {
  const source = await resolveSource(p, force);
  if (!source) throw Error("此供应商未配置额度接口");
  if (!p.key && !p.balanceToken) throw Error("请先填写供应商密钥");
  const raw = await readJSON(
    source.url,
    p.balanceToken || p.key,
    source.custom ? p.balanceMethod : "GET",
    source.custom ? 8000 : 15000,
  );
  const parsed = source.read(raw);
  return stamp(p, parsed.amount, parsed.display);
}

async function persist(id: string, row: Row) {
  const c = await catalog();
  const provider = c.providers.find((item) => item.id === id);
  if (!provider) return;
  provider.lastBalance = row.amount;
  provider.lastBalanceDisplay = row.balance;
  provider.balanceTime = row.time;
  await save(pathFor("catalog"), c);
}

async function readOne(p: Row, force: boolean) {
  const hit = cache.get(p.id);
  if (!force && hit && Date.now() - hit.at < ttl) return hit.row;
  const known =
    !!p.balanceURL || !!vendorSource(p) || probesBalance(p) || p.lastBalance != null;
  if (!known) return cached(p);
  try {
    const row = await queryProviderBalance(p, force);
    cache.set(p.id, { at: Date.now(), row });
    await persist(p.id, row);
    return row;
  } catch (e) {
    const error = e instanceof Error ? e.message : "余额查询失败";
    if (error === "此供应商未配置额度接口") return cached(p);
    const previous = cached(p, error) ?? {
      name: p.name,
      provider: p.id,
      balance: "—",
      error,
      time: new Date().toISOString(),
      windows: [],
    };
    cache.set(p.id, { at: Date.now(), row: previous });
    return previous;
  }
}

export async function listQuotas(force = false) {
  return serial(async () => {
    const rows: Row[] = [];
    for (const provider of (await catalog()).providers) {
      if (provider.off) continue;
      const row = await readOne(provider, force);
      if (row) rows.push(row);
    }
    return { rows };
  });
}

export async function refreshQuota(id: string) {
  if (!id) throw Error("请指定供应商");
  return serial(async () => {
    const provider = (await catalog()).providers.find((item) => item.id === id);
    if (!provider) throw Error("供应商不存在");
    const row = await readOne(provider, true);
    if (!row) throw Error("此供应商未配置额度接口");
    return row;
  });
}

export function isDeepSeek(p: Row) {
  return hosts(p).includes("api.deepseek.com");
}
