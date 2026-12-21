import { reserve } from "./limits.ts";
import { deadline } from "./deadline.ts";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { once } from "node:events";
import { networkInterfaces } from "node:os";
import {
  catalog,
  groups,
  options,
  endpoint,
  headers,
  type Catalog,
} from "./catalog.ts";
import { Redactor, mapStrings } from "./redaction.ts";
import { version, load, pathFor, gatewayAddress, type Row } from "./runtime.ts";
import { entries, append } from "./logs.ts";
import { startRecording } from "./gateway-sessions.ts";
import { pluginId } from "../shared/plugin-identity.ts";
const routes: Record<string, string> = {
  "chat/completions": "chat",
  messages: "anthropic",
  "messages/count_tokens": "anthropic",
  responses: "responses",
  systemone: "decide",
};
const turns = new Map<string, number>();
let serial = 0;
function choices(
  c: Catalog,
  ref: string,
  history: Row[],
  seen = new Set<string>(),
): Row[] {
  if (seen.has(ref) || seen.size >= 16) return [];
  seen.add(ref);
  if (!ref.startsWith("group/")) {
    const p = c.providers.find(
      (p) =>
        !p.off &&
        (ref.startsWith(p.id + "/") ||
          p.models.some((v: Row) => v.id === ref && v.on)),
    );
    if (!p) return [];
    const id = ref.startsWith(p.id + "/") ? ref.slice(p.id.length + 1) : ref;
    return p.models.some((v: Row) => v.id === id && v.on) ? [{ p, id }] : [];
  }
  const g = groups(c).find((g) => g.ref === ref && !g.disabled);
  if (!g) return [];
  const members: string[] = g.members.filter(
    (m: string) => !g.off?.includes(m),
  );
  if (g.routing === "manual")
    return members.includes(g.pick) ? choices(c, g.pick, history, seen) : [];
  if (["usage", "fast"].includes(g.routing)) {
    const scores = new Map<string, number>();
    for (const m of members) {
      const recent = history.filter(
        (v) => m === v.provider + "/" + v.served && v.status < 400,
      );
      scores.set(
        m,
        g.routing === "fast"
          ? recent.length
            ? recent.reduce((sum, v) => sum + v.ms, 0) / recent.length
            : 0
          : recent.reduce((sum, v) => sum + v.in + v.out, 0),
      );
    }
    members.sort((a, b) => scores.get(a)! - scores.get(b)!);
  }
  if (g.routing === "rotate" && members.length) {
    const n = turns.get(ref) ?? 0;
    members.push(...members.splice(0, n % members.length));
    turns.set(ref, n + 1);
  }
  if (g.routing === "weight") {
    const weight = (id: string) => Math.max(1, Number(g.weights?.[id] ?? 1));
    let ticket = Math.random() * members.reduce((n, id) => n + weight(id), 0);
    const i = members.findIndex((id) => (ticket -= weight(id)) < 0);
    if (i > 0) members.unshift(...members.splice(i, 1));
  }
  return members.flatMap((m) => choices(c, m, history, seen));
}
function send(res: ServerResponse, status: number, v: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(v));
}
function metering(row: Row, v: Row) {
  const u = v.usage ?? v.message?.usage ?? v.response?.usage ?? v.usageMetadata;
  if (!u) return;
  row.in = Number(
    u.input_tokens ?? u.prompt_tokens ?? u.promptTokenCount ?? row.in,
  );
  row.out = Number(
    u.output_tokens ?? u.completion_tokens ?? u.candidatesTokenCount ?? row.out,
  );
  row.cache_read = Number(
    u.cache_read_input_tokens ??
      u.prompt_tokens_details?.cached_tokens ??
      row.cache_read ??
      0,
  );
  row.cache_write = Number(
    u.cache_creation_input_tokens ?? row.cache_write ?? 0,
  );
}
async function stream(
  response: Response,
  res: ServerResponse,
  r: Redactor,
  row: Row,
  capture?: (event: Row) => void,
) {
  const decoder = new TextDecoder();
  let buffer = "";
  const fragments = new Map<string, (text: string) => Row>();
  function flush() {
    for (const [id, v] of r.flush()) {
      const build = fragments.get(id);
      if (build) res.write(`data: ${JSON.stringify(build(v))}\n\n`);
    }
  }
  function event(block: string) {
    const lines = block.split(/\r?\n/);
    const payload = lines
      .filter((s) => s.startsWith("data:"))
      .map((s) => s.slice(5).trimStart())
      .join("\n");
    if (!payload || payload === "[DONE]") {
      if (payload) flush();
      res.write(block + "\n\n");
      return;
    }
    let msg: Row;
    try {
      msg = JSON.parse(payload);
    } catch {
      throw Error("无效的流式响应");
    }
    metering(row, msg);
    capture?.(msg);
    if (
      ["content_block_stop", "message_stop", "response.completed"].includes(
        msg.type,
      ) ||
      msg.choices?.some((c: Row) => c.finish_reason)
    )
      flush();
    const delta = (id: string, text: string, build: (s: string) => Row) => {
      fragments.set(id, build);
      return r.delta(text, id);
    };
    if (typeof msg.delta?.text === "string")
      msg.delta.text = delta("a" + msg.index, msg.delta.text, (s) => ({
        ...msg,
        delta: { ...msg.delta, text: s },
      }));
    if (typeof msg.delta === "string")
      msg.delta = delta("r" + msg.output_index, msg.delta, (s) => ({
        ...msg,
        delta: s,
      }));
    for (const choice of msg.choices ?? [])
      if (typeof choice.delta?.content === "string")
        choice.delta.content = delta(
          "c" + choice.index,
          choice.delta.content,
          (s) => ({
            ...msg,
            choices: [{ ...choice, delta: { ...choice.delta, content: s } }],
          }),
        );
    for (const candidate of msg.candidates ?? [])
      for (const part of candidate.content?.parts ?? [])
        if (typeof part.text === "string")
          part.text = delta("g" + candidate.index, part.text, (s) => ({
            candidates: [
              { index: candidate.index, content: { parts: [{ text: s }] } },
            ],
          }));
    const out = mapStrings(msg, (t) => r.restore(t));
    res.write(
      [
        ...lines.filter((s) => !s.startsWith("data:")),
        "data: " + JSON.stringify(out),
      ].join("\n") + "\n\n",
    );
  }
  const body = response.body! as unknown as AsyncIterable<Uint8Array>;
  for await (const part of body) {
    buffer += decoder.decode(part, { stream: true });
    if (buffer.length > 8 << 20) throw Error("分片过大");
    const chunks = buffer.split(/\r?\n\r?\n/);
    buffer = chunks.pop()!;
    for (const b of chunks) event(b);
    if (res.writableNeedDrain)
      await once(res, "drain", { signal: deadline(10000) });
  }
  buffer += decoder.decode();
  if (buffer.trim()) event(buffer);
  flush();
}
async function handler(req: IncomingMessage, res: ServerResponse) {
  const local = req.socket.remoteAddress === "127.0.0.1";
  const url = new URL(req.url || "/", "http://localhost");
  const path = url.pathname;
  const error = (status: number, message: string) =>
    send(res, status, { error: { message, type: "gateway_error" } });
  if (req.headers.origin || req.headers["x-magpie-ts-hop"])
    return error(403, "禁止跨域或循环请求");
  if (local && path === "/" && req.method === "GET")
    return send(res, 200, {
      name: pluginId,
      serves: pluginId,
      pid: process.pid,
      version,
    });
  const c = await catalog();
  const auth = String(
    req.headers["x-api-key"] ||
      req.headers["x-goog-api-key"] ||
      req.headers.authorization?.replace(/^Bearer /i, "") ||
      "",
  );
  const localAgent = /^magpie-ts-(claude|pi|opencode|gemini|codex|qwen)$/.exec(
    auth,
  )?.[1];
  const caller = c.keys.find((k) => !k.off && k.secret === auth);
  if (
    !caller &&
    (!local ||
      (!localAgent &&
        auth !== "magpie" &&
        !(path === "/v1/models" && req.method === "GET")))
  )
    return error(401, "缺少有效的网关密钥");
  if (path === "/v1/models" && req.method === "GET")
    return send(res, 200, {
      object: "list",
      data: options(c).map((m) => ({
        id: m.id,
        object: "model",
        owned_by: m.providerName,
      })),
    });
  const gem =
    /^\/v1beta\/models\/(.+):(generateContent|streamGenerateContent)$/.exec(
      path,
    );
  const route = path.replace(/^\/(?:v1\/){0,2}/, "");
  const api = gem
    ? "gemini"
    : Object.hasOwn(routes, route)
      ? routes[route]
      : "";
  if (req.method !== "POST" || !api) return error(404, "未开放此路径");
  const parts: Buffer[] = [];
  let n = 0;
  for await (const chunk of req) {
    n += chunk.length;
    if (n > 16 << 20) return error(413, "请求过大");
    parts.push(chunk);
  }
  let input: Row;
  try {
    input = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (!input || Array.isArray(input) || typeof input !== "object")
      throw Error();
  } catch {
    return error(400, "需要 JSON 对象");
  }
  const ref = gem ? decodeURIComponent(gem[1]) : String(input.model ?? "");
  const group = ref.startsWith("group/")
    ? groups(c).find((g) => g.ref === ref)
    : undefined;
  const history =
    group && groups(c).some((g) => ["usage", "fast"].includes(g.routing))
      ? await entries("usage")
      : [];
  const targets = choices(c, ref, history);
  for (const key of targets[0]?.p.fallback ?? [])
    for (const alt of choices(c, key, history))
      if (!targets.some((t) => t.id === alt.id && t.p.id === alt.p.id))
        targets.push(alt);
  if (!targets.length) return error(404, "模型不可用");
  const settings = await load<Row>(pathFor("settings"), {});
  const recording = route === "messages/count_tokens" ? undefined : await startRecording(input, settings);
  const started = Date.now();
  serial = Math.max(serial + 1, started * 1000);
  const row: Row = {
    id: serial,
    seq: serial,
    t: new Date().toISOString(),
    time: new Date().toISOString(),
    agent: localAgent || "api",
    in: 0,
    out: 0,
    model: ref,
    group: group
      ? { id: group.id, name: group.name, routing: group.routing }
      : undefined,
    order: targets.map(({ id, p }) => ({
      id: p.id + "/" + id,
      provider: p.id,
      model: id,
      name: p.name,
    })),
    purpose: api,
    status: 502,
    tries: [],
  };
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  const timer = setTimeout(() => controller.abort(), 180000);
  let redactor: Redactor | undefined;
  let finalize = () => {
    res.end();
  };
  const complete = (status: number, value: unknown) => {
    finalize = () => send(res, status, value);
  };
  try {
    for (const { id, p } of targets) {
      if (!p[api]) continue;
      const release = reserve(p);
      if (!release) {
        row.status = 429;
        row.tries.push({
          id: p.id + "/" + id,
          provider: p.id,
          model: id,
          status: 429,
        });
        continue;
      }
      try {
        const r = (redactor = new Redactor(p.unredacted ? {} : settings));
        row.bypass = !!p.unredacted;
        const draft = { ...input };
        for (const [key, value] of Object.entries(p.extraBody ?? {})) {
          const k = key.replace(/^!/, "");
          if (
            [
              "model",
              "stream",
              "__proto__",
              "constructor",
              "prototype",
            ].includes(k)
          )
            continue;
          if (key.startsWith("!") || !Object.hasOwn(draft, k)) draft[k] = value;
        }
        const payload = mapStrings(draft, (text, k) => r.mask(text, k));
        if (!gem) payload.model = id;
        const max = p.outputs?.[id] ?? p.outputs?.["*"];
        if (max > 0) {
          if (gem) {
            payload.generationConfig ??= {};
            payload.generationConfig.maxOutputTokens = Math.min(
              max,
              payload.generationConfig.maxOutputTokens ?? max,
            );
          } else if (api !== "decide" && route !== "messages/count_tokens") {
            const param =
              api === "responses"
                ? "max_output_tokens"
                : payload.max_completion_tokens
                  ? "max_completion_tokens"
                  : "max_tokens";
            payload[param] = Math.min(max, payload[param] ?? max);
          }
        }
        const target =
          endpoint(
            p,
            api,
            gem ? `models/${encodeURIComponent(id)}:${gem[2]}` : route,
          ) + (gem?.[2] === "streamGenerateContent" ? "?alt=sse" : "");
        const attempt: Row = {
          id: p.id + "/" + id,
          provider: p.id,
          model: id,
          status: 502,
        };
        row.tries.push(attempt);
        row.provider = p.id;
        row.providerName = p.name;
        row.served = id;
        const h = headers(p, api);
        if (p.passUserAgent && req.headers["user-agent"])
          h["user-agent"] = req.headers["user-agent"];
        const response = await fetch(target, {
          method: "POST",
          headers: { ...h, "x-magpie-ts-hop": "1" },
          body: JSON.stringify(payload),
          signal: controller.signal,
          redirect: "error",
        }).catch(() => null);
        if (!response) {
          row.status = controller.signal.aborted ? 504 : 502;
          if (controller.signal.aborted) break;
          continue;
        }
        attempt.status = row.status = response.status;
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status === 429 || response.status >= 500) continue;
          return error(response.status, "上游拒绝请求");
        }
        row.ttft = Date.now() - started;
        if (
          response.headers.get("content-type")?.includes("text/event-stream")
        ) {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
          });
          await stream(response, res, r, row, recording?.accept);
          return;
        }
        const result = (await response.json()) as Row;
        metering(row, result);
        recording?.accept(result);
        return complete(
          response.status,
          mapStrings(result, (t) => r.restore(t)),
        );
      } finally {
        release();
      }
    }
    return error(
      row.status,
      row.status === 429
        ? "供应商已达到调用上限"
        : "没有可用的同协议上游，请检查模型和端点",
    );
  } catch (e) {
    row.status = 502;
    finalize = () => {};
    throw e;
  } finally {
    clearTimeout(timer);
    row.ms = Date.now() - started;
    row.done = true;
    if (res.destroyed && !res.writableEnded) row.status = 499;
    await append("usage", row);
    await recording?.finish(row)?.catch(() => console.warn("网关会话保存失败"));
    if (
      redactor &&
      (settings.redact || settings.redactPersonal || redactor.values.length)
    )
      await append("redaction", {
        key: String(row.seq),
        t: row.t,
        what: api,
        bypass: row.bypass,
        model: ref,
        agent: row.agent,
        provider: row.provider,
        n: redactor.values.length,
        values: redactor.values,
        back: redactor.back,
      });
    if (!res.writableEnded) finalize();
  }
}
export class Gateway {
  private server?: ReturnType<typeof createServer>;
  lan = false;
  failure = "";
  get running() {
    return !!this.server?.listening;
  }
  async start(lan: boolean) {
    if (this.running && this.lan === lan) return;
    await this.close();
    const server = (this.server = createServer((req, res) => {
      void handler(req, res).catch(() => {
        if (!res.headersSent)
          send(res, 502, { error: { message: "网关处理失败" } });
        else if (!res.writableEnded) res.destroy();
      });
    }));
    try {
      server.listen(8888, lan ? "0.0.0.0" : "127.0.0.1");
      await once(server, "listening");
      this.lan = lan;
      this.failure = "";
    } catch {
      this.failure = "无法监听 8888，请检查端口占用。未连接其他网关。";
      this.lan = false;
      throw Error(this.failure);
    }
  }
  async close() {
    const server = this.server;
    this.server = undefined;
    if (server?.listening)
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
  }
  info() {
    const urls = this.lan
      ? Object.values(networkInterfaces())
          .flat()
          .filter((v) => v?.family === "IPv4" && !v.internal)
          .map((v) => ({ url: `http://${v!.address}:8888` }))
      : [];
    return {
      urls,
      url: "http://" + gatewayAddress(),
      lan: this.lan,
      running: this.running,
      mine: this.running,
      version,
      error: this.failure,
    };
  }
}
