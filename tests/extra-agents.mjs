import { registerHooks } from "node:module";
import { mkdtemp, mkdir, symlink, rm } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import assert from "node:assert/strict";
const home = await mkdtemp("/tmp/magts-cli-");
const bin = join(home, "bin"),
  cwd = join(home, "project");
await mkdir(bin);
await mkdir(cwd);
const tools = process.env.EXTRA_BINS;
const all = ["opencode", "gemini", "qwen"];
for (const id of all)
  await symlink(
    (id === "opencode" && process.env.OPENCODE_TEST_BIN) || join(tools, id),
    join(bin, id),
  );
process.env.HOME = home;
process.env.PATH = bin + ":/usr/local/bin:/usr/bin:/bin";
const loader = registerHooks({
  resolve(specifier, ctx, next) {
    return next(
      specifier.startsWith("./") &&
        !specifier.endsWith(".ts") &&
        ctx.parentURL?.endsWith("index.server.ts")
        ? specifier + ".ts"
        : specifier,
      ctx,
    );
  },
});
const { default: contribute } = await import("../index.server.ts");
loader.deregister();
const { managedEngine } = await import("../server/engine.ts");
let open;
const dispose = contribute({
  handle() {},
  addHook(name, fn) {
    if (name === "agent.open.before") open = fn;
  },
});
const upstream = createServer(async (req, res) => {
  let raw = "";
  for await (const part of req) raw += part;
  const b = JSON.parse(raw || "{}");
  console.log("mock", req.url, b.model);
  const gem =
    req.url.includes("generateContent") || req.url.includes("GenerateContent");
  const stream = !!b.stream || req.url.includes("streamGenerateContent");
  const choice = { role: "assistant", content: "TS_OK" };
  const reply = gem
    ? {
        candidates: [
          {
            content: { role: "model", parts: [{ text: "TS_OK" }] },
            index: 0,
            finishReason: "STOP",
          },
        ],
        usageMetadata: {
          promptTokenCount: 3,
          candidatesTokenCount: 2,
          totalTokenCount: 5,
        },
      }
    : {
        id: "chatcmpl-qa",
        object: stream ? "chat.completion.chunk" : "chat.completion",
        created: 1700000000,
        model: b.model,
        choices: [
          {
            index: 0,
            [stream ? "delta" : "message"]: choice,
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
      };
  res.writeHead(200, {
    "content-type": stream ? "text/event-stream" : "application/json",
  });
  res.end(
    stream
      ? "data: " +
          JSON.stringify(reply) +
          "\n\n" +
          (gem ? "" : "data: [DONE]\n\n")
      : JSON.stringify(reply),
  );
});
try {
  await new Promise((ok) => upstream.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${upstream.address().port}`;
  const api = await managedEngine.connect();
  const post = (path, b) => api(path, "POST", b);
  for (const [id, model] of [
    ["chat", "qwen-plus"],
    ["gemini", "gemini-2.5-flash"],
  ])
    await post("provider/save", {
      id,
      name: id,
      key: "local-only",
      baseAPI: id,
      [id]: url,
      models: [model],
    });
  for (const provider of all) {
    const request = {
      purpose: "interactive",
      provider,
      env: { PATH: process.env.PATH },
    };
    assert.equal(await open({ request }), undefined);
    await post("agents/connect/" + provider, {});
    await post("set", {
      agent: provider,
      field: "model",
      value:
        provider === "gemini" ? "gemini/gemini-2.5-flash" : "chat/qwen-plus",
    });
    assert.equal(
      await open({ request: { ...request, purpose: "internal" } }),
      undefined,
    );
    const { env } = await open({ request });
    const opts = {
      cwd,
      env: {
        HOME: home,
        CI: "1",
        GEMINI_CLI_TRUST_WORKSPACE: "true",
        NO_COLOR: "1",
        OPENCODE_DISABLE_AUTOUPDATE: "1",
        OPENCODE_DISABLE_MODELS_FETCH: "1",
        ...env,
      },
      timeout: 32000,
      maxBuffer: 2 << 20,
    };
    try {
      const prompt = "Answer with TS_OK only. Do not use tools.";
      const exec = promisify(execFile);
      const cmd = join(bin, provider);
      const v = await exec(cmd, ["--version"], opts);
      console.log(provider, v.stdout.trim().slice(-60));
      const proc = exec(
        cmd,
        provider === "opencode" ? ["run", prompt] : ["-p", prompt],
        opts,
      );
      proc.child.stdin.end();
      const out = await proc;
      assert.match(out.stdout, /TS_OK/);
      assert.ok(
        (await api("usage/requests")).rows.some(
          (r) => r.agent === provider && r.status === 200,
        ),
      );
      console.log("PASS", provider, "launch hook, CLI, gateway and usage");
    } catch (e) {
      console.log(
        "FAIL",
        provider,
        e.message.slice(-550),
        e.stdout?.slice(-200),
        e.stderr?.slice(-330),
      );
      process.exitCode = 1;
    }
    await post("agents/disconnect/" + provider, {});
    assert.equal(await open({ request }), undefined);
  }
} finally {
  await dispose();
  upstream.closeAllConnections();
  upstream.close();
  await rm(home, { recursive: true, force: true });
}
