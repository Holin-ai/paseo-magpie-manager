import { RE2JS } from "./parsers.ts";
import { randomBytes, randomUUID } from "node:crypto";
import { deadline } from "./deadline.ts";
import { load, pathFor, save, label, type Row } from "./runtime.ts";
export const catalog = () =>
  load<{
    providers: Row[];
    groups: Row[];
    found: boolean;
    skip: string[];
    keys: Row[];
  }>(pathFor("catalog"), {
    providers: [],
    groups: [],
    found: false,
    skip: [],
    keys: [],
  });
export type Catalog = Awaited<ReturnType<typeof catalog>>;
export const protocols = ["chat", "responses", "anthropic", "gemini", "decide"];
export function modelList(c: Catalog) {
  return c.providers
    .filter((p) => !p.off)
    .flatMap((p) =>
      p.models
        .filter((m: Row) => m.on)
        .map((m: Row) => ({
          id: p.id + "/" + m.id,
          name: m.name || m.id,
          providerName: p.name,
          api: p.baseAPI,
          context: p.contexts?.[m.id] ?? p.contexts?.["*"],
          output: p.outputs?.[m.id] ?? p.outputs?.["*"],
        })),
    ) as Row[];
}
export function groups(c: Catalog) {
  const rows = c.groups.map((g): Row => {
    const members = new Set<string>(g.members);
    for (const expr of g.match ?? []) {
      const pattern = RE2JS.compile(
        expr.startsWith("re:")
          ? expr.slice(3)
          : "^" +
              expr
                .split("*")
                .map((part: string) => RE2JS.quote(part))
                .join(".*") +
              "$",
      );
      for (const m of modelList(c))
        if (pattern.matcher(m.id).find()) members.add(m.id);
    }
    return { ...g, members: [...members] };
  });
  if (c.found) {
    const byName = new Map<string, string[]>();
    for (const m of modelList(c)) {
      const [id, ...rest] = m.id.split("/");
      if (c.skip.includes(id)) continue;
      const key = rest.join("/");
      byName.set(key, [...(byName.get(key) ?? []), m.id]);
    }
    for (const [name, members] of byName)
      if (members.length > 1)
        rows.push({
          id: "auto-" + encodeURIComponent(name),
          name,
          members,
          auto: true,
          routing: "order",
        });
  }
  return rows.map((g) => ({ ...g, ref: "group/" + g.id }) as Row);
}

// The editor needs the original selection, not a snapshot of wildcard matches.
function groupCatalog(c: Catalog) {
  const configured = new Map(c.groups.map(g => [g.id, g.members]));
  const resolved = groups(c);
  const byRef = new Map(resolved.map(g => [g.ref, g]));
  return resolved.map(g => {
    const holds = new Set<string>();
    const pending = [...g.members];
    while (pending.length) {
      const nested = byRef.get(pending.pop());
      if (!nested || holds.has(nested.id)) continue;
      holds.add(nested.id);
      pending.push(...nested.members);
    }
    return {
      ...g, id: g.id as string, members: g.members as string[],
      holds: [...holds], configuredMembers: configured.get(g.id) ?? g.members,
    };
  });
}

export function options(c: Catalog) {
  const list = groups(c).filter((g) => !g.disabled),
    models = modelList(c);
  const hidden = new Set(
    list.filter((g) => g.unlists).flatMap((g) => g.members),
  );
  return [
    ...models.filter((m) => !hidden.has(m.id)),
    ...list.map((g) => ({
      id: g.ref,
      name: g.name,
      routeGroup: true,
      context: g.context,
      providerName: "路由组",
      api: models.find((m) => g.members.includes(m.id))?.api ?? "anthropic",
    })),
  ];
}
export function publicProvider(p: Row) {
  const { key, headers, balanceToken, accessKey, proxy, ...view } = p;
  return {
    ...view,
    keySet: !!key,
    key: { set: !!key },
    host: new URL(p[p.baseAPI]).host,
    ready: true,
    headers: Object.fromEntries(
      Object.keys(headers ?? {}).map((k) => [k, "••••••"]),
    ),
  };
}
export function validateURL(value: string) {
  const url = new URL(value);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.password ||
    url.username ||
    url.hash ||
    url.search
  )
    throw Error("仅支持不含凭据、参数和片段的 HTTP(S) 端点");
  if (
    url.port === "8888" &&
    ["127.0.0.1", "localhost", "[::1]", "0.0.0.0"].includes(url.hostname)
  )
    throw Error("上游不能指向本插件");
  return url.href.replace(/\/+$/, "");
}
export function endpoint(p: Row, api: string, route: string) {
  const base = validateURL(p[api]);
  if (api === "gemini")
    return base.replace(/\/v1beta$/, "") + "/v1beta/" + route;
  if (base.endsWith("/" + route)) return base;
  return base.replace(/\/v1$/, "") + "/v1/" + route;
}
export function headers(p: Row, api: string) {
  const h: Record<string, string> = { "content-type": "application/json" };
  if (api === "anthropic") h["anthropic-version"] = "2023-06-01";
  if (p.key) {
    const key =
      api === "anthropic"
        ? "x-api-key"
        : api === "gemini"
          ? "x-goog-api-key"
          : "authorization";
    h[key] = key === "authorization" ? "Bearer " + p.key : p.key;
  }
  for (const [k, v] of Object.entries(p.headers ?? {})) {
    if (
      typeof v !== "string" ||
      /^(host|content-length|connection|transfer-encoding|cookie)$/i.test(k)
    )
      throw Error("无效的自定义请求头");
    h[k.toLowerCase()] = v;
  }
  return h;
}
async function listModels(p: Row) {
  const api = p[p.baseAPI] ? p.baseAPI : protocols.find((k) => p[k])!;
  const url =
    p.modelsURL || p.catalog
      ? validateURL(p.modelsURL || p.catalog)
      : endpoint(p, api, "models");
  const r = await fetch(url, {
    headers: headers(p, api),
    redirect: "error",
    signal: deadline(15000),
  });
  if (!r.ok) throw Error("模型列表返回 HTTP " + r.status);
  const raw = (await r.json()) as Row;
  return (raw.data ?? raw.models ?? [])
    .map((m: Row) => ({
      id: m.id || m.name?.replace(/^models\//, ""),
      name: m.displayName || m.id || m.name,
      on: true,
    }))
    .filter((m: Row) => m.id);
}
export async function changeCatalog(c: Catalog, path: string, b: Row) {
  const [kind, op] = path.split("/");
  const done = async (result: Row = { ok: true }) => {
    await save(pathFor("catalog"), c);
    return result;
  };
  if (kind === "caller-keys") {
    let secret: string | undefined;
    const random = () => randomBytes(32).toString("base64url");
    const i = c.keys.findIndex((k) => k.id === b.key);
    if (op === "add-key") {
      secret = b.secret || random();
      if (
        !secret ||
        secret.length < 16 ||
        c.keys.some((k) => k.secret === secret)
      )
        throw Error("自定义密钥至少需要 16 个字符且不能重复");
      c.keys.push({ id: randomUUID(), name: label(b.name), secret });
    } else if (op) {
      if (i < 0) throw Error("密钥不存在");
      const key = c.keys[i];
      if (op === "remove-key") c.keys.splice(i, 1);
      else if (op === "rotate-key") key.secret = secret = random();
      else if (op === "copy-key") secret = key.secret;
      else if (op === "rename-key") key.name = label(b.name);
      else key.off = op === "off-key";
    }
    const result = { keys: c.keys.map(({ secret, ...p }) => p), secret };
    return op ? done(result) : result;
  }
  if (kind === "groups") {
    const models = modelList(c);
    const templates = ["steady", "usage", "rotate"].map((kind) => ({
      kind,
      group: {
        id: kind,
        name: kind,
        routing: kind === "steady" ? "order" : kind,
        members: models.map((v) => v.id),
      },
    }));
    if (!op)
      return {
        groups: groupCatalog(c),
        models,
        found: c.found,
        skip: c.skip,
        templates: models.length ? templates : [],
        skippable: c.providers.map(({ id, name }) => ({ id, name })),
      };
    if (op === "found") c.found = !!b.on;
    else if (op === "skip") c.skip = b.skip;
    else {
      if (op === "template")
        b = {
          ...templates.find((t) => t.kind === b.kind)?.group,
          name: b.name,
        };
      const i = c.groups.findIndex((g) => g.id === (b.from || b.id));
      if (op === "delete" || op === "switch") {
        if (i < 0) throw Error("未找到路由组");
        if (op === "delete") c.groups.splice(i, 1);
        else c.groups[i].disabled = b.disabled ?? !b.on;
      } else {
        const id = label(b.id);
        if (
          !/^[a-z0-9_.-]+$/.test(id) ||
          ![
            "",
            "order",
            "usage",
            "rotate",
            "weight",
            "fast",
            "manual",
          ].includes(b.routing ?? "")
        )
          throw Error("路由组 ID 或策略无效");
        if (b.match != null && !Array.isArray(b.match)) throw Error("模式无效");
        for (const expr of b.match ?? []) {
          if (typeof expr !== "string" || !expr.trim() || expr.length > 500)
            throw Error("模式无效");
          if (expr.startsWith("re:")) {
            try {
              if (!expr.slice(3).trim()) throw Error();
              RE2JS.compile(expr.slice(3));
            } catch { throw Error("正则表达式格式错误"); }
          }
        }
        if (
          !Array.isArray(b.members) ||
          (!b.members.length && !b.match?.length) ||
          b.members.some((m: any) => typeof m !== "string") ||
          b.members.includes("group/" + id) ||
          c.groups.some((g, j) => j !== i && g.id === id)
        )
          throw Error("路由组成员或名称无效");
        if (b.from && i < 0) throw Error("未找到路由组");
        const { ref, from, configuredMembers, holds, auto, ...fields } = b;
        const group = { ...fields, id, members: [...new Set<string>(b.members)] };
        const next = [...c.groups];
        if (i >= 0) next[i] = group;
        else next.push(group);
        const candidate = groupCatalog({ ...c, groups: next }).find(g => g.id === id)!;
        if (candidate.holds.includes(id)) throw Error("路由组不能循环引用");
        const enabled = candidate.members.filter((m: string) => !b.off?.includes(m));
        if (!enabled.length && candidate.members.length) throw Error("请至少启用一个成员");
        if (b.routing === "manual" && !enabled.includes(b.pick))
          throw Error("请选择一个已启用的成员");
        if (b.routing === "weight" && enabled.some((m: string) => {
          const weight = b.weights?.[m] ?? 1;
          return !Number.isSafeInteger(weight) || weight < 1;
        })) throw Error("权重必须为正整数");
        c.groups = next;
      }
    }
    return done();
  }
  const index = c.providers.findIndex((v) => v.id === b.id);
  const prev = c.providers[index];
  if (["delete", "on", "off"].includes(op)) {
    if (!prev) throw Error("供应商不存在");
    if (op === "delete") c.providers.splice(index, 1);
    else prev.off = op === "off";
    return done();
  }
  const p: Row = { ...prev, ...b };
  if (p.proxy && p.proxy !== "direct")
    throw Error("此版本暂不支持单独配置供应商代理");
  if (!p.key) p.key = prev?.key || "";
  if (b.headers)
    p.headers = Object.fromEntries(
      Object.entries(b.headers).map(([k, v]) => [
        k,
        v === "••••••" ? prev?.headers?.[k] : v,
      ]),
    );
  // Credentials are reused only for hosts previously authorized for this provider.
  const origin = (s: string) => new URL(validateURL(s)).origin;
  if (prev) {
    const known = new Set(
      [...protocols, "catalog", "modelsURL"]
        .filter((k) => prev[k])
        .map((k) => origin(prev[k])),
    );
    const reused =
      (prev.key && !b.key) ||
      Object.values(b.headers ?? prev.headers ?? {}).some(
        (v) => v === "••••••",
      ) ||
      (!b.headers && Object.keys(prev.headers ?? {}).length > 0);
    if (
      reused &&
      [...protocols, "base", "catalog", "modelsURL"].some(
        (k) => b[k] && !known.has(origin(b[k])),
      )
    )
      throw Error("切换主机时请重新输入密钥和自定义请求头");
    if (
      prev.balanceToken &&
      !b.balanceToken &&
      b.balanceURL &&
      (!prev.balanceURL || origin(prev.balanceURL) !== origin(b.balanceURL))
    )
      throw Error("切换余额主机时请重新输入令牌");
  }
  if (op === "detect" || op === "test") {
    const api = b.protocol || p.baseAPI || "chat";
    if (!protocols.includes(api)) throw Error("协议不支持");
    if (b.base) p[api] = validateURL(b.base);
    p.baseAPI = api;
    const models: string[] = b.detectModels?.length
      ? b.detectModels.slice(0, 30)
      : [b.model || b.picked?.[0] || (await listModels(p))[0]?.id];
    if (!models[0]) throw Error("请先选择模型");
    const probe = async (model: string) => {
      const t = Date.now();
      const text = "Reply OK";
      const route =
        api === "chat"
          ? "chat/completions"
          : api === "anthropic"
            ? "messages"
            : api === "gemini"
              ? "models/" + encodeURIComponent(model) + ":generateContent"
              : api === "responses"
                ? "responses"
                : "systemone";
      const payload =
        api === "gemini"
          ? {
              contents: [{ parts: [{ text }] }],
              generationConfig: { maxOutputTokens: 4 },
            }
          : api === "responses"
            ? { model, input: text, max_output_tokens: 16 }
            : api === "decide"
              ? {
                  model,
                  state: { message: text },
                  questions: { ok: { type: "choice", criteria: { ok: "OK" } } },
                }
              : {
                  model,
                  messages: [{ role: "user", content: text }],
                  max_tokens: 4,
                };
      const response = await fetch(endpoint(p, api, route), {
        method: "POST",
        headers: headers(p, api),
        body: JSON.stringify(payload),
        redirect: "error",
        signal: deadline(12000),
      }).catch(() => null);
      await response?.body?.cancel();
      return {
        model,
        results: [
          {
            model,
            protocol: api,
            base: p[api],
            ok: !!response?.ok,
            status: response?.status,
            ms: Date.now() - t,
            error: response?.ok
              ? ""
              : response
                ? "HTTP " + response.status
                : "请求失败",
          },
        ],
      };
    };
    const result = [];
    for (const model of models) result.push(await probe(model));
    return b.detectModels ? { models: result } : result[0];
  }
  if (op === "list" || op === "models") {
    const models = await listModels(p);
    return { models, provider: { models } };
  }
  if (op === "balance") {
    const { queryProviderBalance } = await import("./quotas.ts");
    const result = await queryProviderBalance(p);
    if (prev) {
      prev.lastBalance = result.amount;
      prev.lastBalanceDisplay = result.balance;
      prev.balanceTime = result.time;
      await done();
    }
    return {
      balance: result.amount,
      amount: result.amount,
      display: result.balance,
      ok: true,
    };
  }
  if (op !== "save") throw Error("未知供应商操作");
  p.id = label(p.id);
  if (p.id === "group") throw Error("供应商 ID 不能为 group");
  for (const k of ["balanceURL", "catalog", "modelsURL"])
    if (p[k]) p[k] = validateURL(p[k]);
  if (prev && b.new) throw Error("供应商 ID 已存在");
  if (!protocols.includes(p.baseAPI) || !p[p.baseAPI])
    throw Error("请填写接口地址");
  for (const k of protocols) if (p[k]) p[k] = validateURL(p[k]);
  p.name = label(p.name);
  p.models = b.models?.length
    ? b.models.map((v: string | Row) =>
        typeof v === "string" ? { id: v, name: v, on: true } : v,
      )
    : b.noModels
      ? []
      : await listModels(p);
  if (index >= 0) c.providers[index] = p;
  else c.providers.push(p);
  return done({ provider: publicProvider(p) });
}
