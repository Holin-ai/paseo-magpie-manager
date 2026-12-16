/** Server-only bridge to Magpie's HTTP APIs: gateway port first, web page port only as fallback. */
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
const origin = process.env.MAGPIE_WEB_ORIGIN ?? "http://127.0.0.1:3430";
const gatewayOrigin = process.env.MAGPIE_GATEWAY_ORIGIN ?? "http://127.0.0.1:3425";
let cookie = "";
let signingIn: Promise<void> | undefined;
const webKey = async () => process.env.MAGPIE_WEB_KEY ?? await readFile(`${homedir()}/.config/magpie/paseo-web-key`, "utf8").then(s => s.trim()).catch(() => "");
async function signIn() {
  const key = await webKey();
  if (!key) throw new Error("未设置 MAGPIE_WEB_KEY：请在 Paseo daemon 环境中配置本机 Magpie Web 密钥");
  if (!signingIn) signingIn = (async () => {
    const res = await fetch(`${origin}/?k=${encodeURIComponent(key)}`, { redirect: "manual", signal: AbortSignal.timeout(8000) });
    if (res.status !== 303) throw new Error(`Magpie 登录失败 (${res.status})`);
    cookie = res.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    if (!cookie) throw new Error("Magpie 未返回登录 cookie");
  })().finally(() => { signingIn = undefined; });
  await signingIn;
}
/** Paths the gateway (3425) serves natively under /v1/magpie/* with bearer auth — no web-page port, no cookie.
 *  Probed live on magpie 0.1.6437: these return 200/400; everything else under /api/* is web-page-port only. */
const gatewayPaths = new Set(["usage", "usage/quotas", "usage/requests", "quotas", "quotas/history", "accounts", "statusline", "trace", "mcp", "route"]);
/** Gateway has no /api counterpart for these; go straight to the web page port instead of double-hitting the gateway. */
const gatewayMissing = new Set(["state", "providers", "provider/list", "provider/models", "provider/save", "provider/delete", "provider/test", "provider/balance", "provider/detect", "provider/on", "provider/off", "profile/save", "profile/use", "settings/lan", "sessions/manage", "sessions/transcript", "sessions/recording", "sessions/reads", "sessions/export", "sessions/delete", "sessions/restore", "sessions/purge", "sessions/search", "sessions/markdown", "groups/save", "groups/delete", "groups/switch", "groups/add", "groups/found", "groups/skip", "groups/template", "caller-keys", "caller-keys/add-key", "caller-keys/rename-key", "caller-keys/on-key", "caller-keys/off-key", "caller-keys/copy-key", "caller-keys/rotate-key", "caller-keys/remove-key", "library/instructions/save", "library/servers/save", "library/servers/agents", "library/servers/remove", "library/hooks/save", "library/hooks/agents", "library/hooks/remove", "library/subagents/save", "library/subagents/agents", "library/subagents/remove", "library/skills/save", "library/skills/agents", "library/skills/probe", "library/skills/install", "library/skills/update", "library/skills/import", "library/skills/import-all", "library/skills/remove-found", "library/skill", "library/rtk", "library/rtk/install", "library/rtk/upgrade", "library/rtk/path", "agents/rescan", "set", "settings", "groups", "sessions", "upstream", "plugins", "masking/summary", "usage/heatmap"]);
const prefersGateway = (base: string) => gatewayPaths.has(base) && !gatewayMissing.has(base);
const reads = new Set(["state", "providers", "settings", "sessions", "library", "usage", "usage/quotas", "groups", "upstream", "caller-keys", "masking/summary", "plugins"]);
function allowed(path: string, method: string) {
  if (method !== "GET" && method !== "POST") return false;
  if (/[#\\\\]|\.\./.test(path)) return false;
  const [base, query = ""] = path.split("?");
  if (path.split("?").length > 2) return false;
  const params = new URLSearchParams(query);
  const usageRead = ['usage', 'usage/requests', 'usage/heatmap', 'context'].includes(base);
  const queryKeys = usageRead ? ['period', 'offset', 'limit', 'agent', 'provider', 'purpose', 'failed', 'retried', 'q', 'via'] : base === "library/skill" ? ["name", "file"] : base === "gateway/history" ? ["day"] : base === "gateway/call" ? ["id", "route"] : base === "gateway/trace" ? ["after", "wait"] : ["sessions/transcript", "sessions/manage", "sessions/search", "sessions/markdown", "sessions/export"].includes(base) ? ["agent", "id", "q"] : base === "usage/quotas/refresh" ? ["provider", "user"] : [];
  if ([...params.keys()].some(key => !queryKeys.includes(key))) return false;
  if (query && !queryKeys.length) return false;
  if (method === 'GET' && /^icons\/[a-zA-Z0-9_.-]+$/.test(base)) return true;
  if (base === "library/skill") return method === "GET" && !!params.get("name");
  if (base === "gateway/history") return method === "GET" && (!params.get("day") || /^\d{4}-\d{2}-\d{2}$/.test(params.get("day")!));
  if (base === "gateway/call") return method === "GET" && params.has("id") !== params.has("route") && /^\d+$/.test(params.get("id") ?? params.get("route") ?? "");
  if (base === "gateway/trace") return method === "GET" && /^\d+$/.test(params.get("after") ?? "0") && /^(0|1)$/.test(params.get("wait") ?? "0");
  if (base === "sessions/transcript" || base === "sessions/markdown") return method === "GET" && !!params.get("agent") && !!params.get("id");
  if (base === "sessions/export") return method === "POST" && !!params.get("agent") && !!params.get("id");
  if (usageRead) return method === 'GET';
  if (base === 'library/rtk') return method === 'GET' || method === 'POST';
  if (/^library\/rtk\/(install|upgrade|path)$/.test(base)) return method === 'POST';
  if (base === "sessions/manage") return method === "GET";
  if (base === "sessions/search") return method === "GET" && !!params.get("agent") && !!params.get("q");
  if (base === "usage/quotas/refresh") return method === "POST" && !!params.get("provider");
  if (base === "usage/clear") return method === "POST";
  return method === "GET" ? reads.has(base) :
    /^(sessions\/(reads|recording|delete|restore|purge|export|terminal|carry|relocate-claude)|caller-keys\/(add-key|rename-key|on-key|off-key|copy-key|rotate-key|remove-key)|settings\/lan|icons\/(favicon|url)|set|agents\/rescan|agents\/(connect|disconnect)\/[a-z0-9_-]+|provider\/(save|delete|test|balance|list|models|detect|on|off)|groups\/(save|delete|switch|template|found|skip)|profile\/(save|use)|library\/(instructions\/save|servers\/(save|agents|remove|import)|hooks\/(save|agents|remove)|subagents\/(save|agents|remove)|skills\/(save|agents|remove|probe|install|update|import|import-all|remove-found))|settings)$/.test(base);
}
export async function officialRequest(path: string, method = "GET", body?: unknown) {
  if (!allowed(path, method)) throw new Error("此接口未开放给插件");
  const asset = path.match(/^icons\/(builtin-[a-zA-Z0-9_-]+\.(?:svg|png))$/);
  const [base] = path.split("?");
  const viaGateway = !asset && prefersGateway(base);
  if (!viaGateway && !cookie) await signIn();
  const resource = asset ? `/icons/${asset[1].slice(8)}` : `/api/${path}`;
  const gatewayResource = `/v1/magpie/${path}`;
  const build = (originUrl: string, res: string, bearer?: string) => () => fetch(`${originUrl}${res}`, {
    method, headers: {
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(bearer ? {} : { Cookie: cookie, Origin: originUrl }),
      "Content-Type": "application/json",
    },
    body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
    signal: AbortSignal.timeout(/^library\/rtk\/(install|upgrade)$/.test(path) ? 300000 : path === 'provider/detect' && Array.isArray((body as {detectModels?:unknown}|undefined)?.detectModels) ? 125000 : 30000), redirect: "error",
  });
  let request = viaGateway
    ? build(gatewayOrigin, gatewayResource, await webKey())
    : build(origin, resource);
  let res = await request();
  if (viaGateway && res.status === 404) {
    // 网关未覆盖的路由：回退网页端口（一次登录），并把结果记进缺失表避免下次再撞 404。
    gatewayMissing.add(base);
    gatewayPaths.add(base);
    if (!cookie) await signIn();
    request = build(origin, resource);
    res = await request();
  }
  if (!viaGateway && res.status === 401) { await signIn(); request = build(origin, resource); res = await request(); }
  if (method === 'GET' && path.startsWith('icons/') && res.ok) {
    const mime = (res.headers.get('content-type') ?? '').split(';')[0];
    if (!['image/svg+xml','image/png','image/jpeg','image/webp','image/x-icon','image/vnd.microsoft.icon'].includes(mime)) throw new Error('图标格式未识别');
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > 1024 * 1024) throw new Error('图标超过 1 MB');
    if (mime === 'image/svg+xml') return { svg: bytes.toString('utf8'), mime };
    return { uri: `data:${mime};base64,${bytes.toString('base64')}`, mime };
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`Magpie ${path} (${res.status}): ${text.slice(0, 500)}`);
  try { return JSON.parse(text); } catch { throw new Error(`Magpie ${path} 返回的不是 JSON`); }
}
