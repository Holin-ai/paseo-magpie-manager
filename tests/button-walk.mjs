// Click every Magpie TS panel control and check the function it claims.
// Disposable home, local mock provider, isolated Chromium. Does not touch the live plugin.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, symlink, utimes, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createRequire, registerHooks } from "node:module";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const exec = promisify(execFile);
const home = await mkdtemp("/tmp/magts-buttons-");
const bin = join(home, "bin");
const cwd = join(home, "project");
const deps = process.env.MOBILE_DEPS || "/tmp/magpie-ts-mobile";
const chrome = process.env.TEST_CHROMIUM || "chromium";
const outDir = process.env.SHOT_DIR || "/tmp/magpie-ts-button-shots";
const load = createRequire(resolve(deps, "package.json"));
const { chromium } = load("playwright-core");
const { build } = load("esbuild");
const results = [];
const requests = [];
const model = "claude-sonnet-4-5";

process.env.HOME = home;
process.env.PATH = bin;
process.env.HTTPS_PROXY = process.env.HTTP_PROXY = "http://127.0.0.1:1";
process.env.NO_PROXY = "127.0.0.1,localhost";

const { managedEngine: engine } = await import("../server/engine.ts");
const { agentHome, runtime, runtimeEnv } = await import("../server/runtime.ts");
const loader = registerHooks({
  resolve(specifier, ctx, next) {
    return next(
      specifier.startsWith("./") && !specifier.endsWith(".ts") && ctx.parentURL?.endsWith("index.server.ts")
        ? specifier + ".ts"
        : specifier,
      ctx,
    );
  },
});
const { default: contribute } = await import("../index.server.ts");
loader.deregister();

const mock = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const json = (data) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  if (req.url?.includes("/models")) return json({ data: [{ id: model, type: "model", object: "model" }] });
  if (req.url?.includes("count_tokens")) return json({ input_tokens: 22 });
  if (req.url === "/favicon.ico") {
    res.writeHead(200, { "content-type": "image/png" });
    res.end(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
    return;
  }
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
  requests.push([req.url, body.model, !!body.stream]);
  const usage = { input_tokens: 22, output_tokens: 3 };
  const content = { type: "text", text: "BUTTON_OK" };
  const message = { id: "msg_btn", type: "message", role: "assistant", content: [], model: body.model || model, stop_reason: null, usage };
  if (!body.stream) return json({ ...message, content: [content], stop_reason: "end_turn", choices: [{ message: { role: "assistant", content: "BUTTON_OK" } }] });
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  const event = (type, data = {}) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  event("message_start", { message });
  event("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  event("content_block_delta", { index: 0, delta: { type: "text_delta", text: content.text } });
  event("content_block_stop", { index: 0 });
  event("message_delta", { delta: { stop_reason: "end_turn" }, usage });
  event("message_stop");
  res.end();
});

async function ageJsonl(dir) {
  const old = new Date(Date.now() - 120000);
  let names;
  try { names = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of names) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await ageJsonl(path);
    else if (entry.name.endsWith(".jsonl") || entry.name.endsWith(".json")) await utimes(path, old, old);
  }
}

const cleanup = [];
try {
  for (const dir of [bin, cwd, agentHome, join(runtime, "data"), outDir]) await mkdir(dir, { recursive: true });
  for (const cmd of ["sh", "bash", "env", "git", "uname", "which", "ps", "cat", "ls", "pwd", "date", "mkdir", "sed", "head", "grep", "rg", "tr", "cut", "dirname", "readlink", "realpath", "id", "sort", "tail", "wc", "find", "xargs", "printf", "sleep", "true", "false", "whoami", "hostname", "stat", "touch", "ln", "chmod", "cp", "mv", "timeout", "awk"]) {
    await symlink("/usr/bin/" + cmd, join(bin, cmd));
  }
  await symlink(process.env.TEST_RTK || "rtk", join(bin, "rtk"));
  await symlink(process.env.CLAUDE_TEST_BIN || "claude", join(bin, "claude"));
  await symlink(process.env.TEST_BUN || "bun", join(bin, "bun"));
  await symlink(process.execPath, join(bin, "node"));
  await symlink("/usr/lib/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js", join(bin, "pi"));
  await writeFile(join(runtime, "data/settings.json"), '{"noAutoUpdate":true,"port":8888}');
  await mkdir(join(agentHome, ".claude/skills/next-check"), { recursive: true });
  await writeFile(join(agentHome, ".claude/skills/next-check/SKILL.md"), "---\nname: next-check\ndescription: button walk\n---\nQA_ONLY\n");
  await mkdir(join(home, ".claude/skills/sample-button"), { recursive: true });
  await writeFile(join(home, ".claude/skills/sample-button/SKILL.md"), "---\nname: sample-button\ndescription: local sample\n---\nBODY\n");
  await mkdir(join(home, ".agents/skills/install-me"), { recursive: true });
  await writeFile(join(home, ".agents/skills/install-me/SKILL.md"), "---\nname: install-me\ndescription: install sample\n---\nINSTALL\n");
  await mkdir(join(home, ".claude"), { recursive: true });
  await writeFile(join(home, ".claude.json"), JSON.stringify({ mcpServers: { "local-claude": { command: "true" } } }));
  await writeFile(join(home, ".claude/CLAUDE.md"), "local instructions\n");
  await mkdir(join(home, ".claude/agents"), { recursive: true });
  await writeFile(join(home, ".claude/agents/sample-helper.md"), "helper\n");
  await writeFile(join(home, ".claude/settings.json"), JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ command: "true" }] }] } }));
  await new Promise((ok, fail) => mock.once("error", fail).listen(0, "127.0.0.1", ok));
  const url = "http://127.0.0.1:" + mock.address().port;
  const handlers = new Map();
  const piOverride = { additionalModels: [], shownModels: ["existing/model"] };
  const context = { paseo: { config: {
    get: async () => ({ config: { providers: { pi: piOverride, claude: { additionalModels: [], shownModels: [] }, codex: { additionalModels: [], shownModels: [] } } } }),
    patch: async ({ providers }) => { for (const [id, value] of Object.entries(providers || {})) if (id === "pi") Object.assign(piOverride, value); },
  } } };
  const dispose = contribute({
    handle(contract, fn) { handlers.set(contract.name, async input => contract.output.parse(await fn(contract.input.parse(input), context))); },
    addHook() {},
  });
  cleanup.push(dispose);
  const api = await engine.connect();
  const post = (path, body = {}) => api(path, "POST", body);
  await post("provider/save", { id: "local-qa", key: "test-only", name: "Local QA", baseAPI: "anthropic", anthropic: url, new: true, models: [model] });
  for (const id of ["claude", "pi"]) {
    await post("agents/connect/" + id);
    const state = await api("state");
    const agent = state.agents.find(item => item.id === id);
    const field = agent.fields.find(item => item.key === "model");
    const option = field.options.find(item => JSON.stringify(item).includes("local-qa"));
    await post("set", { agent: id, field: "model", value: option.value });
  }
  await post("sessions/recording", { on: true });
  const env = { ...runtimeEnv(), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1", PI_SKIP_VERSION_CHECK: "1", PI_OFFLINE: "1", DISABLE_TELEMETRY: "1" };
  for (const [cmd, args] of [
    ["claude", ["--print", "--tools", "", "--disable-slash-commands", "--output-format", "text", "Reply BUTTON_OK"]],
    ["pi", ["-p", "--no-tools", "--no-extensions", "--no-skills", "--no-prompt-templates", "Reply BUTTON_OK"]],
  ]) {
    const proc = exec(join(bin, cmd), args, { cwd, env, timeout: 25000, maxBuffer: 4 << 20 });
    proc.child.stdin.end();
    const stdout = (await proc).stdout;
    assert.match(stdout, /BUTTON_OK/);
  }
  await wait(400);
  await post("library/skills/import", { name: "next-check" });
  await post("library/servers/save", { old: "", server: { name: "next-test", transport: "stdio", command: "true", args: [], agents: ["claude"] } });

  const sdk = `
    import React from 'react';
    export const useRpc = c => React.useCallback(input => window.invoke(c.name, input), [c.name]);
    export const openExternalUrl = async url => { window.opened = url; };
    export const copyText = async text => { window.copied = text; };
    export function Icon(){ return null; }`;
  const app = `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
    import {MagpieManagerPanel} from "./client/panel";
    const query = new QueryClient({defaultOptions:{queries:{retry:false}}});
    createRoot(document.getElementById("root")).render(<QueryClientProvider client={query}>
      <MagpieManagerPanel theme={{colors:{surface0:"#ffffff"}}}/>
    </QueryClientProvider>);`;
  const bundled = await build({
    stdin: { contents: app, loader: "jsx", resolveDir: process.cwd() },
    write: false, bundle: true, jsx: "automatic",
    alias: Object.fromEntries(["react", "react-dom", "@tanstack/react-query", "react-native"].map(id => [id, join(deps, "node_modules", id === "react-native" ? "react-native-web" : id)])),
    define: { "process.env.NODE_ENV": '"production"', __DEV__: "false" },
    plugins: [{ name: "paseo-ui", setup(b) {
      b.onResolve({ filter: /^@getpaseo\/plugin\/client/ }, () => ({ path: "sdk", namespace: "test" }));
      b.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: sdk, loader: "jsx", resolveDir: process.cwd() }));
    } }],
  });

  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--disable-dev-shm-usage", "--disable-background-networking"] });
  const pageErrors = [];

  async function openPanel(width, height) {
    const page = await browser.newPage({ viewport: { width, height }, locale: "zh-CN" });
    page.setDefaultTimeout(6000);
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.route("**/*", route => route.abort());
    await page.exposeFunction("invoke", async (name, input) => handlers.get(name)(input));
    await page.setContent('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body,#root{display:flex;flex:1;height:100%;width:100%;margin:0;flex-direction:column;overflow:hidden}</style><div id="root"></div>');
    await page.addScriptTag({ content: bundled.outputFiles[0].text });
    await page.getByText("Claude Code").waitFor();
    await page.getByRole("button", { name: "刷新", exact: true }).waitFor();
    return page;
  }

  async function walk(page, compact) {
    const tag = compact ? "360" : "1280";
    const seen = new Set();
    const bodyText = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ");
    const alertText = async () => {
      const alerts = page.getByRole("alert");
      if (!(await alerts.count())) return "";
      return (await alerts.first().innerText()).trim();
    };
    async function recover() {
      for (const label of ["取消", "关闭", "返回", "关闭安装", "关闭扫描", "返回扫描结果", "取消选择"]) {
        const loc = page.getByText(label, { exact: true });
        if (await loc.count()) {
          try { await loc.last().click({ timeout: 800 }); } catch {}
        }
      }
      try { await page.keyboard.press("Escape"); } catch {}
      await page.waitForTimeout(200);
    }
    async function step(name, run, { expectError } = {}) {
      const id = tag + " · " + name;
      if (seen.has(id)) return;
      seen.add(id);
      try {
        await run();
        const alert = await alertText();
        if (expectError) {
          assert.ok(alert.includes(expectError), "expected error " + expectError + ", got " + alert);
        } else if (alert && !/已删除|已保存|已复制|备份/.test(alert)) {
          throw new Error("unexpected alert: " + alert);
        }
        results.push({ name: id, ok: true, detail: expectError ? alert : "" });
        console.log("PASS", id, expectError ? alert.slice(0, 80) : "");
      } catch (error) {
        const detail = String(error.message || error).slice(0, 240);
        results.push({ name: id, ok: false, detail });
        console.log("FAIL", id, detail);
        try { console.log("PAGE", (await bodyText()).slice(0, 280)); } catch {}
        try { await page.screenshot({ path: join(outDir, tag + "-" + name.replace(/[^\w\u4e00-\u9fff]+/g, "_") + ".png") }); } catch {}
        await recover();
      }
    }
    const tap = async locator => {
      await locator.scrollIntoViewIfNeeded();
      await locator.click();
      await page.waitForTimeout(180);
    };
    const role = (kind, name, exact = true) => page.getByRole(kind, { name, exact }).last();
    const text = (label, exact = true) => page.getByText(label, { exact }).last();
    const label = name => page.getByLabel(name).last();
    const expectText = async value => { await page.getByText(value, { exact: false }).first().waitFor(); };
    const waitIdle = async () => { await page.getByRole("button", { name: "刷新", exact: true }).waitFor(); };
    const goTab = async name => { await tap(role("tab", name)); await waitIdle(); };
    const onLibrary = async () => {
      await goTab("资源库");
      if (await page.getByRole("tab", { name: "全部", exact: true }).count()) await tap(role("tab", "全部"));
    };
    const toggle = async name => {
      const sw = page.getByRole("switch", { name });
      if (await sw.count()) return tap(sw.last());
      const box = page.getByRole("checkbox", { name });
      if (await box.count()) return tap(box.last());
      throw new Error("missing switch " + name);
    };

    await step("顶栏 · 刷新", async () => {
      await tap(role("button", "刷新"));
      await expectText("Claude Code");
    });
    await step("顶栏 · 设置", async () => {
      await tap(role("button", "设置"));
      await expectText("外观");
    });
    for (const theme of ["浅色", "深色", "跟随 Paseo"]) {
      await step("设置 · " + theme, async () => {
        await tap(text(theme));
        await expectText("外观");
      });
    }
    await step("设置 · English", async () => {
      await tap(text("English"));
      await expectText("Language");
    });
    await step("设置 · 简体中文", async () => {
      await tap(text("简体中文"));
      await expectText("语言");
    });
    await step("设置 · 返回", async () => {
      await tap(text("返回"));
      await expectText("路由组");
    });
    await step("顶栏 · 关闭设置", async () => {
      await tap(role("button", "设置"));
      await expectText("外观");
      await tap(role("button", "关闭设置"));
      await expectText("Claude Code");
    });

    await step("Agent · Pi 模型", async () => {
      await goTab("Agent");
      await tap(role("button", "Pi 模型"));
      await label("搜索模型").waitFor();
    });
    await step("模型选择 · 搜索", async () => {
      if (!(await page.getByLabel("搜索模型").count())) {
        await tap(role("button", "Pi 模型"));
        await label("搜索模型").waitFor();
      }
      await label("搜索模型").fill("local-qa");
      await expectText(model);
    });
    await step("模型选择 · 收藏星标", async () => {
      const star = page.getByRole("button", { name: "收藏 local-qa/" + model });
      await tap(star);
      await page.getByRole("button", { name: "取消收藏 local-qa/" + model }).waitFor();
    });
    await step("模型选择 · 收藏页", async () => {
      await tap(role("tab", "收藏"));
      await expectText("local-qa");
    });
    await step("模型选择 · 全部", async () => {
      await tap(role("tab", "全部"));
      await expectText(model);
    });
    await step("模型选择 · 最近", async () => {
      await tap(role("tab", "最近"));
    });
    await step("模型选择 · 选择模型", async () => {
      await tap(role("tab", "全部"));
      await tap(page.getByText("local-qa/" + model, { exact: true }).last());
      await page.waitForTimeout(400);
      await waitIdle();
      await expectText("已接入");
    });
    await step("Agent · 思考等级", async () => {
      await goTab("Agent");
      await tap(role("button", "Pi 思考等级"));
      await expectText("Pi · 思考等级");
      await tap(text("high"));
      await waitIdle();
      await expectText("high");
    });
    await step("Agent · 资源", async () => {
      await goTab("Agent");
      await tap(role("button", "Pi 资源"));
      await expectText("本机技能");
    });
    await step("资源库 · 重新扫描", async () => {
      await onLibrary();
      await tap(role("tab", "Skills"));
      await tap(text("重新扫描"));
      await expectText("匹配");
    });
    await step("资源库 · 搜索本地技能", async () => {
      await onLibrary();
      await tap(role("tab", "Skills"));
      await tap(text("本机技能"));
      await label("搜索本地技能").fill("sample-button");
      await expectText("sample-button");
      await label("搜索本地技能").fill("install-me");
      await expectText("install-me");
    });
    await step("资源库 · 全部来源", async () => {
      await onLibrary();
      await tap(role("tab", "Skills"));
      await tap(text("本机技能"));
      await label("搜索本地技能").fill("");
      if (await page.getByText("全部来源", { exact: true }).count()) await tap(text("全部来源"));
      await expectText("install-me");
    });
    await step("资源库 · 查看本地技能", async () => {
      await onLibrary();
      await tap(role("tab", "Skills"));
      await tap(text("本机技能"));
      await label("搜索本地技能").fill("install-me");
      await tap(role("button", "查看本地技能 install-me"));
      await expectText("检查安装操作");
    });
    await step("资源库 · 返回扫描结果", async () => {
      await tap(text("返回扫描结果"));
      await expectText("本机技能");
    });
    await step("资源库 · 确认安装技能", async () => {
      await onLibrary();
      await tap(role("tab", "Skills"));
      await tap(text("本机技能"));
      await label("搜索本地技能").fill("install-me");
      await tap(role("button", "查看本地技能 install-me"));
      await tap(text("检查安装操作"));
      await expectText("确认安装技能");
      await tap(text("确认安装技能"));
      await page.getByText("关闭扫描").waitFor({ state: "hidden" });
      await expectText("本机技能");
    });
    await step("资源库 · 安装技能取消", async () => {
      await onLibrary();
      await tap(role("tab", "Skills"));
      await tap(text("＋ 安装技能"));
      await expectText("扫描技能来源");
      await tap(text("关闭安装"));
      await expectText("本机技能");
    });
    await step("资源库 · 扫描技能来源", async () => {
      await onLibrary();
      await tap(role("tab", "Skills"));
      await tap(text("＋ 安装技能"));
      await label("技能来源").fill(join(home, ".claude/skills/sample-button"));
      await tap(text("扫描技能来源"));
      await expectText("sample-button");
      await tap(text("关闭安装"));
    });
    await step("资源库 · 技能库", async () => {
      await onLibrary();
      await tap(role("tab", "Skills"));
      await tap(page.getByRole("tab", { name: /技能库/ }).first());
      await expectText("next-check");
      await expectText("install-me");
    });
    await step("资源库 · 搜索技能", async () => {
      await label("搜索技能").fill("next-check");
      await expectText("next-check");
      await label("搜索技能").fill("");
    });
    await step("资源库 · 收藏筛选", async () => {
      await tap(text("☆ 收藏"));
      await tap(text("★ 已收藏"));
    });
    await step("资源库 · 收藏技能", async () => {
      await tap(role("button", "收藏技能 next-check"));
      await tap(role("button", "取消收藏技能 next-check"));
    });
    await step("资源库 · 分发开关", async () => {
      const claude = page.getByRole("button", { name: "Claude Code", exact: true }).last();
      await tap(claude);
      await expectText("待分发");
      await tap(text("清空"));
    });
    await step("资源库 · 应用更改", async () => {
      await tap(page.getByRole("button", { name: "Pi", exact: true }).last());
      await tap(text("应用更改"));
      await tap(text("取消"));
      await tap(text("应用更改"));
      await tap(text("确认应用"));
      await waitIdle();
    });
    await step("资源库 · 编辑正文", async () => {
      await tap(text("编辑正文"));
      await label("技能正文").waitFor();
      await label("技能正文").fill((await label("技能正文").inputValue()) + "\n");
      await tap(text("关闭"));
      await expectText("丢弃修改并关闭");
      await tap(text("继续编辑文件"));
      await tap(text("保存文件"));
      await tap(text("返回编辑"));
      await tap(text("保存文件"));
      await tap(text("确认保存文件"));
      await waitIdle();
    });
    await step("资源库 · 关闭技能编辑", async () => {
      await expectText("next-check");
      await expectText("编辑正文");
    });
    await step("资源库 · 更新技能取消", async () => {
      await onLibrary();
      await tap(role("tab", "Skills"));
      await tap(page.getByRole("tab", { name: /技能库/ }).first());
      if (await page.getByText("更新", { exact: true }).count()) {
        await tap(text("更新"));
        await expectText("确认更新技能");
        await tap(text("取消更新"));
      }
      await expectText("next-check");
    });
    await step("资源库 · MCP", async () => {
      await onLibrary();
      await tap(role("tab", "MCP"));
      await expectText("next-test");
    });
    await step("资源库 · 重新扫描本机资源", async () => {
      await tap(text("重新扫描"));
      await expectText("MCP");
    });
    await step("资源库 · 搜索本机资源", async () => {
      await label("搜索本机资源").fill("local-claude");
      await expectText("local-claude");
      await label("搜索本机资源").fill("");
    });
    await step("资源库 · 编辑与分发", async () => {
      await tap(text("编辑与分发"));
      await label("MCP 命令").waitFor();
      await tap(role("tab", "JSON"));
      await tap(role("tab", "参数"));
      await tap(text("＋ 添加参数"));
      await tap(text("移除"));
      await tap(text("关闭"));
    });
    await step("资源库 · 添加 MCP", async () => {
      await tap(text("＋ 添加 MCP 服务器"));
      await label("MCP 名称").fill("button-mcp");
      await tap(text("http"));
      await tap(text("sse"));
      await tap(text("stdio"));
      await label("MCP 命令").fill("true");
      await tap(text("保存 MCP 服务器"));
      await tap(text("确认保存并分发"));
      await expectText("button-mcp");
    });
    await step("资源库 · 移除 MCP", async () => {
      const row = page.locator("div").filter({ hasText: "button-mcp" }).filter({ hasText: "移除" }).last();
      await tap(row.getByText("移除", { exact: true }));
      await tap(text("确认保存并分发"));
      await page.waitForTimeout(400);
      assert.equal(await page.getByText("button-mcp", { exact: true }).count(), 0);
    });
    await step("资源库 · 指令", async () => {
      await onLibrary();
      await tap(role("tab", "指令"));
      await expectText("共享指令");
    });
    await step("资源库 · 共享指令开关", async () => {
      await toggle("共享指令 Claude Code");
      await waitIdle();
      await toggle("共享指令 Claude Code");
      await waitIdle();
    });
    await step("资源库 · 新建指令", async () => {
      await tap(text("＋ 新建一套"));
      await expectText("指令编辑与分发");
      await label("共享指令文本").fill("button walk instructions");
      await tap(text("保存与分发"));
      await tap(text("确认保存并分发"));
      await waitIdle();
      await expectText("共享指令");
    });
    if (compact) {
      await step("资源库 · 更多", async () => {
        await tap(text("更多 ⌄"));
        await expectText("子代理");
      });
    }
    await step("资源库 · 子代理", async () => {
      await onLibrary();
      await tap(role("tab", "子代理"));
      await tap(text("＋ 添加子代理"));
      await label("资源名称").fill("qa-sub");
      await label("子 Agent 提示词").fill("local only");
      await tap(text("保存与分发资源"));
      await tap(text("确认保存与分发"));
      await expectText("qa-sub");
    });
    await step("资源库 · 编辑子代理", async () => {
      await tap(text("编辑与分发"));
      await label("描述").fill("edited");
      await toggle("分发资源到 Claude Code");
      await tap(text("保存与分发资源"));
      await tap(text("确认保存与分发"));
      await expectText("qa-sub");
    });
    await step("资源库 · 移除子代理", async () => {
      await tap(text("移除资源"));
      await tap(text("取消移除"));
      await tap(text("移除资源"));
      await tap(text("确认移除资源"));
      await page.waitForTimeout(300);
      assert.equal(await page.getByText("qa-sub", { exact: true }).count(), 0);
    });
    await step("资源库 · Hooks", async () => {
      await onLibrary();
      await tap(role("tab", "Hooks"));
      await tap(text("＋ 添加 Hook"));
      await label("资源名称").fill("qa-hook");
      await tap(text("after-tool"));
      await label("Hook 命令").fill("true");
      await tap(text("保存与分发资源"));
      await tap(text("确认保存与分发"));
      await expectText("qa-hook");
      await tap(text("移除资源"));
      await tap(text("确认移除资源"));
    });
    await step("资源库 · RTK", async () => {
      await onLibrary();
      await tap(role("tab", "RTK"));
      await expectText("重新检测");
    });
    await step("RTK · 重新检测", async () => {
      await tap(text("重新检测"));
      await expectText("RTK");
    });
    await step("RTK · 更新链接", async () => {
      await tap(role("link", "更新 RTK ↗"));
      assert.match(await page.evaluate(() => window.opened || ""), /github.com\/rtk-ai\/rtk/);
    });
    await step("RTK · 获取链接", async () => {
      await tap(role("link", "获取 RTK ↗"));
      assert.match(await page.evaluate(() => window.opened || ""), /rtk-ai.app/);
    });
    await step("RTK · Claude 开关", async () => {
      const sw = page.getByRole("switch", { name: /RTK Claude/ });
      if (await sw.count() && await sw.first().isEnabled()) {
        await tap(sw.first());
        await page.waitForTimeout(400);
        await tap(sw.first());
      } else {
        await expectText("RTK");
      }
    });
    if (await page.getByText("加入 Agent PATH", { exact: true }).count()) {
      await step("RTK · 加入 Agent PATH", async () => {
        await tap(text("加入 Agent PATH"));
        await expectText("RTK");
      });
    }

    await goTab("Agent");
    await step("路由组 · 添加后取消", async () => {
      await goTab("Agent");
      await tap(text("＋ 添加路由组"));
      await expectText("路由组名称");
      await tap(text("取消"));
      await expectText("＋ 添加路由组");
    });
    await step("路由组 · 关闭窗口", async () => {
      await tap(text("＋ 添加路由组"));
      await tap(role("button", "关闭路由编辑窗口"));
      await expectText("＋ 添加路由组");
    });
    await step("路由组 · 展开", async () => {
      await tap(role("button", "路由组"));
      await expectText("暂无路由组");
    });
    await step("路由组 · 保存", async () => {
      await tap(text("＋ 添加路由组"));
      await label("路由组名称").fill("按钮组");
      await label("路由组 ID").fill("btn-group");
      await tap(role("button", "local-qa/" + model));
      for (const mode of ["轮转", "最低用量", "速度优先", "按顺序", "按权重"]) await tap(role("radio", mode));
      await label("成员权重 local-qa/" + model).fill("2");
      await tap(role("radio", "手动"));
      await tap(text("● 当前指定成员"));
      await toggle("停用 local-qa/" + model);
      await toggle("启用 local-qa/" + model);
      await tap(text("高级选项"));
      await label("路由匹配模式").fill("local-qa/*");
      await toggle("只列出本组");
      await tap(text("保存路由组"));
      await waitIdle();
      await tap(role("button", "路由组"));
      await expectText("按钮组");
    });
    await step("路由组 · 编辑后删除", async () => {
      await tap(text("按钮组"));
      await tap(text("编辑"));
      await label("路由组名称").fill("已改按钮组");
      await tap(text("保存路由组"));
      await waitIdle();
      await tap(role("button", "路由组"));
      await tap(text("已改按钮组"));
      await tap(text("删除"));
      await tap(text("取消"));
      await tap(text("删除"));
      await tap(text("确认删除路由组"));
      await waitIdle();
      await tap(role("button", "路由组"));
      await expectText("暂无路由组");
    });

    await step("Agent · 设置详情", async () => {
      await tap(role("button", "Pi 设置"));
      await expectText("详情");
      await tap(text("关闭"));
    });
    await step("Agent · 会话入口", async () => {
      await tap(role("button", "Claude Code 会话"));
      await expectText("显示插件会话");
      await goTab("Agent");
    });

    await goTab("模型");
    await step("模型 · 查找供应商", async () => {
      await goTab("模型");
      await tap(role("tab", "供应商"));
      await label("查找供应商").fill("Local");
      await expectText("Local QA");
      await label("查找供应商").fill("missing-vendor");
      await expectText("尚未添加供应商").catch(async () => {});
      await label("查找供应商").fill("");
      await expectText("Local QA");
    });
    await step("模型 · 账号打码", async () => {
      await tap(text("账号打码：开"));
      await expectText("账号打码：关");
      await tap(text("账号打码：关"));
      await expectText("账号打码：开");
    });
    await step("模型 · 添加供应商取消", async () => {
      await tap(text("＋ 添加供应商"));
      await expectText("自定义中转");
      await tap(text("取消"));
    });
    await step("模型 · 添加并检测供应商", async () => {
      await tap(text("＋ 添加供应商"));
      if (await page.getByRole("button", { name: "Anthropic", exact: true }).count()) await tap(role("button", "Anthropic"));
      await tap(text("自定义中转"));
      await label("供应商名称").fill("Button Relay");
      await label("供应商 Base URL").fill(url);
      await label("供应商 API 密钥").fill("button-key");
      await tap(text("显示"));
      await tap(text("隐藏"));
      await tap(page.getByRole("button", { name: /OpenAI Responses/ }));
      await tap(page.getByRole("button", { name: /Gemini 兼容/ }));
      await tap(page.getByRole("button", { name: /System One/ }));
      await tap(page.getByRole("button", { name: /Anthropic 兼容/ }));
      await label("协议检测模型").fill(model);
      await tap(text("测试所选协议"));
      await page.getByText(/可用|未通过/).first().waitFor({ timeout: 15000 });
      await label("供应商模型 ID").fill(model);
      await tap(text("逐个检测已选模型"));
      await page.waitForTimeout(800);
      await tap(text("获取模型"));
      await expectText("获取到");
      await tap(text("全选筛选结果"));
      await tap(text("取消选择筛选结果"));
      await toggle("选择模型 " + model);
      await tap(text("图片地址…"));
      await label("图标图片地址").fill("http://example.com/icon.png");
      await tap(text("使用图片地址"));
      await expectText("填写 HTTPS 图片地址");
      await tap(text("内置图标"));
      await label("搜索内置图标").fill("a");
      const icon = page.getByRole("button", { name: /内置图标 / }).first();
      if (await icon.count()) await tap(icon);
      await tap(text("使用名称默认图标"));
      await tap(page.getByRole("button", { name: /高级/ }));
      await tap(text("＋ 添加请求头"));
      await label("请求头名称 1").fill("x-button");
      await label("请求头值 1").fill("1");
      await tap(role("button", "{}"));
      await tap(role("button", "键值编辑"));
      await expectText("删除请求头 1");
      await tap(text("删除请求头 1"));
      await tap(text("＋ 添加请求头"));
      await label("请求头名称 1").fill("x-button");
      await label("请求头值 1").fill("1");
      await label("额外请求体 JSON").fill("{}");
      if (await page.getByText("128K", { exact: true }).count()) await tap(text("128K"));
      await toggle("发送未脱敏请求");
      await toggle("发送未脱敏请求");
      if (await page.getByText("添加时段", { exact: true }).count()) {
        await tap(text("添加时段"));
        await tap(text("☐ 周一"));
        await label("时段 1 开始").fill("22:00");
        await label("时段 1 结束").fill("06:00");
        await label("时段 1 倍率").fill("1.5");
        await tap(text("移除时段 1"));
      }
      await tap(page.getByRole("button", { name: /更多端点/ }));
      await label("额外端点 chat").fill(url);
      await tap(text("添加"));
      await waitIdle();
      if (await page.getByText("自定义供应商").count()) await tap(role("button", "关闭"));
      if (await page.getByText("重试", { exact: true }).count()) await tap(text("重试"));
      await waitIdle();
      await expectText("Button Relay");
    });
    await step("模型 · 获取站点图标", async () => {
      await tap(role("button", "打开供应商 Button Relay"));
      await tap(text("获取站点图标"));
      await page.waitForTimeout(500);
      const alert = await alertText();
      assert.ok(alert.includes("HTTPS") || alert.includes("图标") || alert.includes("失败"), alert);
      await tap(role("button", "关闭"));
      if (await page.getByText("重试", { exact: true }).count()) await tap(text("重试"));
      await waitIdle();
    });
    await step("模型 · 编辑保存", async () => {
      if (!(await page.getByText("编辑供应商").count())) await tap(role("button", "编辑供应商 Button Relay"));
      await tap(page.getByRole("button", { name: /高级/ }));
      if (await page.getByText("查询余额", { exact: true }).count()) {
        await tap(text("查询余额"));
        await page.waitForTimeout(400);
      }
      await label("供应商名称").fill("Button Relay 2");
      await tap(text("保存"));
      await waitIdle();
      await expectText("Button Relay 2");
    });
    await step("模型 · 停用再启用", async () => {
      await toggle("启用供应商 Button Relay 2");
      await waitIdle();
      await expectText("已停用");
      await toggle("启用供应商 Button Relay 2");
      await waitIdle();
    });
    await step("模型 · 移除供应商", async () => {
      await tap(role("button", "打开供应商 Button Relay 2"));
      await tap(role("button", "移除供应商"));
      await tap(text("确认删除"));
      await waitIdle();
      assert.equal(await page.getByText("Button Relay 2", { exact: true }).count(), 0);
    });
    await step("模型 · 全部模型", async () => {
      await goTab("模型");
      if (await page.getByText("重试", { exact: true }).count()) await tap(text("重试"));
      await tap(role("tab", "全部模型"));
      await expectText("local-qa");
      await tap(page.getByRole("button", { name: /收藏 .*local-qa/ }).first());
    });
    await step("模型 · 网关", async () => {
      await tap(role("tab", "网关"));
      await tap(text("复制地址"));
      assert.equal(await page.evaluate(() => window.copied), "http://127.0.0.1:8888");
      await tap(text("刷新状态"));
      await expectText("运行中");
    });

    await goTab("会话");
    await step("会话 · 显示插件会话", async () => {
      await goTab("会话");
      await toggle("显示插件会话");
      await page.waitForTimeout(300);
      await toggle("显示插件会话");
      await expectText("个会话");
    });
    await step("会话 · 读取本机会话", async () => {
      await toggle("读取本机会话");
      await page.waitForTimeout(300);
      await toggle("读取本机会话");
    });
    await step("会话 · 搜索", async () => {
      await label("搜索会话").fill("BUTTON");
      await page.waitForTimeout(200);
      await label("搜索会话").fill("no-such-session");
      await expectText("没有匹配会话");
      await label("搜索会话").fill("");
    });
    await step("会话 · 展开项目", async () => {
      const project = page.getByLabel("展开项目会话").first();
      if (await project.count()) {
        await tap(project);
        await tap(project);
      }
      await expectText("个会话");
    });
    await step("会话 · 复制分组副标题", async () => {
      await tap(role("button", "复制分组副标题"));
      assert.ok(await page.evaluate(() => window.copied));
    });
    await step("会话 · 展开会话", async () => {
      await tap(page.locator('[aria-label^="展开会话 "]').first());
      await expectText("BUTTON_OK");
    });
    await step("会话 · 收起会话", async () => {
      if (await page.getByText("收起会话", { exact: true }).count()) {
        await tap(text("收起会话"));
        await tap(text("查看会话"));
      }
      await expectText("BUTTON_OK");
    });
    await step("会话 · 继续", async () => {
      await tap(text("继续"));
      assert.ok(await page.evaluate(() => window.copied));
    });
    await step("会话 · 复制会话 ID", async () => {
      await tap(role("button", "复制会话 ID"));
      assert.ok(await page.evaluate(() => window.copied));
    });
    await step("会话 · 复制继续", async () => {
      if (await page.getByRole("button", { name: "复制继续" }).count()) {
        await tap(role("button", "复制继续"));
        assert.ok(await page.evaluate(() => window.copied));
      }
    });
    await step("会话 · 导出 Markdown", async () => {
      await tap(text("导出 Markdown"));
      await expectText("Markdown 已保存");
    });
    await step("会话 · 换 Agent 取消", async () => {
      await tap(text("换 Agent 继续"));
      await expectText("换 Agent 继续");
      const target = page.getByRole("button", { name: /继续到 / }).first();
      if (await target.count()) await tap(target);
      await tap(text("取消"));
    });
    await step("会话 · 换 Agent 复制命令", async () => {
      await tap(text("换 Agent 继续"));
      const target = page.getByRole("button", { name: /继续到 / }).first();
      await tap(target);
      const action = page.getByText(/转换并复制命令|复制命令/).last();
      await tap(action);
      await page.waitForTimeout(500);
      await tap(text("关闭"));
    });
    await step("会话 · 近期删除保护", async () => {
      const now = new Date();
      async function touch(dir) {
        let names;
        try { names = await readdir(dir, { withFileTypes: true }); } catch { return; }
        for (const entry of names) {
          const path = join(dir, entry.name);
          if (entry.isDirectory()) await touch(path);
          else if (entry.name.endsWith(".jsonl")) await utimes(path, now, now);
        }
      }
      await touch(runtime);
      await tap(role("button", "刷新"));
      await waitIdle();
      await goTab("会话");
      await tap(role("tab", "Claude Code"));
      await page.waitForTimeout(300);
      assert.equal(await page.getByRole("button", { name: "删除会话" }).count(), 0);
      await expectText("继续");
    });
    await ageJsonl(runtime);
    await tap(role("button", "刷新"));
    await waitIdle();
    await goTab("会话");
    await step("会话 · 选择与移入回收站", async () => {
      await goTab("会话");
      await tap(text("选择"));
      await tap(page.getByRole("checkbox").first());
      await tap(text("已选 1 个"));
      await tap(text("取消选择"));
      await tap(text("选择"));
      await tap(page.getByRole("checkbox").first());
      await tap(text("移入回收站"));
      await page.waitForTimeout(500);
      await expectText("回收站");
    });
    await step("会话 · 页内回收站恢复", async () => {
      await tap(page.getByText(/^回收站/).first());
      await expectText("恢复");
      await tap(text("恢复"));
      await page.waitForTimeout(400);
      await tap(page.getByText(/^回收站/).first());
    });
    await step("会话 · 单条删除", async () => {
      await tap(role("button", "删除会话"));
      await tap(text("取消"));
      await tap(role("button", "删除会话"));
      await tap(text("确认删除"));
      await page.waitForTimeout(400);
    });
    await step("会话 · 页内永久删除", async () => {
      await tap(page.getByText(/^回收站/).first());
      if (await page.getByText("永久删除", { exact: true }).count()) {
        await tap(text("永久删除"));
        await tap(text("永久删除"));
        await page.waitForTimeout(400);
      }
      await tap(page.getByText(/^回收站/).first());
    });
    await step("会话 · 项目更多操作", async () => {
      await goTab("会话");
      await tap(role("tab", "Claude Code"));
      if (await page.getByLabel("项目会话更多操作").count()) {
        await tap(role("button", "项目会话更多操作"));
        await expectText("项目会话");
        if (await page.getByText("迁移项目会话", { exact: true }).count()) {
          await tap(text("迁移项目会话"));
          await label("新的项目绝对路径").fill(cwd + "-moved");
          await tap(text("预览迁移"));
          await expectText("将迁移");
          await tap(text("取消"));
        } else {
          await tap(text("取消"));
        }
      }
    });
    await step("会话 · 网关对话", async () => {
      await tap(role("tab", "网关对话"));
      await toggle("记录网关对话");
      await page.waitForTimeout(300);
      await toggle("记录网关对话");
      await expectText("记录网关对话");
    });
    await step("会话 · Pi 页", async () => {
      await tap(role("tab", "Pi"));
      await expectText("显示插件会话");
    });

    await goTab("用量");
    await step("用量 · 概览图表", async () => {
      await goTab("用量");
      await tap(role("tab", "概览"));
      await expectText("用量趋势");
      await tap(role("button", "曲线图"));
      await tap(role("button", "柱状图"));
      const bar = page.locator('[aria-label="用量柱状绘图区"] [role=button]').first();
      if (await bar.count()) await tap(bar);
    });
    for (const name of ["排行", "请求日志", "今天", "7 天", "30 天", "全部", "概览"]) {
      await step("用量 · " + name, async () => { await tap(role("tab", name)); });
    }
    await step("用量 · Token/费用/请求", async () => {
      await tap(role("tab", "费用"));
      await tap(role("tab", "请求"));
      await tap(role("tab", "Token"));
    });
    await step("用量 · 排行维度", async () => {
      await tap(role("tab", "排行"));
      await tap(role("tab", "模型"));
      await tap(role("tab", "Agent"));
      await tap(role("tab", "供应商"));
    });
    await step("用量 · 请求日志详情", async () => {
      await tap(role("tab", "请求日志"));
      await tap(text("查看近期网关记录与原始详情"));
      await expectText("近期网关记录");
      if (await page.getByRole("button", { name: /请求详情 / }).count()) {
        await tap(page.getByRole("button", { name: /请求详情 / }).first());
        await expectText("请求详情");
        await tap(text("关闭"));
      }
      await tap(text("收起近期网关记录"));
    });
    await step("用量 · 搜索与筛选", async () => {
      await label("搜索请求").fill("local-qa");
      await page.waitForTimeout(300);
      await tap(text("Agent  ⌄"));
      await tap(role("tab", "全部"));
      await tap(text("供应商  ⌄"));
      await tap(role("tab", "全部"));
      await tap(text("用途  ⌄"));
      await tap(role("tab", "全部"));
      await tap(role("tab", "失败"));
      await tap(role("tab", "重试后成功"));
      await tap(role("tab", "全部"));
      await tap(role("tab", "网关"));
      await tap(role("tab", "所有来源"));
      await label("搜索请求").fill("");
    });
    await step("用量 · 删除日志取消", async () => {
      await tap(text("删除日志"));
      await tap(text("取消"));
      await expectText("删除日志");
    });
    await step("Agent · 全部日志", async () => {
      await goTab("Agent");
      await tap(text("全部日志 ›"));
      await expectText("请求日志");
    });

    await goTab("脱敏");
    await step("脱敏 · 密钥开关", async () => {
      await goTab("脱敏");
      await toggle("脱敏密钥");
      await page.waitForTimeout(300);
      await toggle("脱敏密钥");
    });
    await step("脱敏 · 个人信息开关", async () => {
      await toggle("脱敏个人信息");
      await page.waitForTimeout(300);
      await toggle("脱敏个人信息");
    });
    for (const name of ["今天", "30 天", "7 天"]) {
      await step("脱敏 · " + name, async () => { await tap(role("tab", name)); });
    }
    await step("脱敏 · 查看明细", async () => {
      const detail = page.getByRole("button", { name: "查看脱敏明细" });
      if (await detail.count()) {
        await tap(detail.first());
        await tap(detail.first());
      } else {
        await expectText("暂无命中记录");
      }
    });
    await step("脱敏 · 自定义规则", async () => {
      await tap(role("tab", "自定义规则"));
      await tap(text("添加规则"));
      await label("规则名称").fill("SAMPLE");
      await tap(role("tab", "正则表达式"));
      await tap(role("tab", "前缀"));
      await label("匹配模式").fill("example_");
      await tap(text("保存规则"));
      await expectText("example_");
      await tap(text("编辑"));
      await label("匹配模式").fill("example2_");
      await tap(text("保存规则"));
      await expectText("example2_");
      await tap(text("移除"));
      await tap(text("取消"));
      await tap(text("移除"));
      await tap(text("确认移除"));
      await expectText("添加规则");
    });
    await step("脱敏 · 预览", async () => {
      await tap(role("tab", "试一试"));
      await label("测试文本").fill("password=V7wDz49KtP3Q");
      await tap(text("预览结果"));
      await expectText("匹配");
    });

    await step("顶栏 · 回收站", async () => {
      await tap(role("button", "回收站"));
      await expectText("回收站");
    });
    await step("回收站 · 刷新", async () => {
      await tap(text("刷新"));
      await expectText("个条目");
    });
    await step("回收站 · 恢复", async () => {
      if (await page.getByText("恢复", { exact: true }).count()) {
        await tap(text("恢复"));
        await page.waitForTimeout(400);
      } else {
        await expectText("回收站为空");
      }
    });
    await step("回收站 · 永久删除取消", async () => {
      await goTab("会话");
      await tap(role("tab", "Pi"));
      await ageJsonl(runtime);
      if (await page.getByRole("button", { name: "删除会话" }).count()) {
        await tap(role("button", "删除会话"));
        await tap(text("确认删除"));
        await page.waitForTimeout(400);
      }
      await tap(role("button", "回收站"));
      if (await page.getByText("永久删除", { exact: true }).count()) {
        await tap(text("永久删除"));
        await tap(text("取消"));
        await tap(text("永久删除"));
        await tap(text("确认永久删除"));
        await page.waitForTimeout(400);
      }
    });
    await step("回收站 · 清空取消后确认", async () => {
      await goTab("会话");
      await ageJsonl(runtime);
      if (await page.getByRole("button", { name: "删除会话" }).count()) {
        await tap(role("button", "删除会话"));
        await tap(text("确认删除"));
        await page.waitForTimeout(400);
      }
      await tap(role("button", "回收站"));
      if (await page.getByText("清空回收站", { exact: true }).count()) {
        const empty = page.getByText("清空回收站", { exact: true }).last();
        const disabled = await empty.evaluate(node => node.closest("[aria-disabled=true], [disabled]"));
        if (!disabled && (await bodyText()).includes("个条目") && !(await bodyText()).includes("0 个条目")) {
          await tap(text("清空回收站"));
          await tap(text("取消"));
          await tap(text("清空回收站"));
          await tap(text("确认清空"));
          await page.waitForTimeout(400);
        }
      }
      await expectText("回收站");
    });

    await goTab("Agent");
    await step("Agent · 断开后重接", async () => {
      await toggle("Pi 接入 Magpie TS");
      await expectText("断开接入");
      await tap(text("确认断开"));
      await waitIdle();
      await expectText("未接入");
      await toggle("Pi 接入 Magpie TS");
      await waitIdle();
      await expectText("已接入");
    });
    await step("用量 · 确认删除日志", async () => {
      await goTab("用量");
      await tap(role("tab", "请求日志"));
      await tap(text("删除日志"));
      await tap(text("确认删除"));
      await page.waitForTimeout(500);
      await expectText("日志已删除");
    });
  }

  const desktop = await openPanel(1280, 900);
  await walk(desktop, false);
  await desktop.close();
  const phone = await openPanel(360, 800);
  try {
    await phone.getByRole("tab", { name: "资源库", exact: true }).click();
    await phone.getByText("本机技能").waitFor();
    await phone.getByText("更多 ⌄").click();
    await phone.getByRole("tab", { name: "子代理", exact: true }).waitFor();
    await phone.getByRole("tab", { name: "Hooks", exact: true }).click();
    await phone.getByRole("tab", { name: "RTK", exact: true }).click();
    await phone.getByText("重新检测").waitFor();
    await phone.getByRole("tab", { name: "Agent", exact: true }).click();
    await phone.getByText("Claude Code").waitFor();
    results.push({ name: "360 · 紧凑导航与更多", ok: true, detail: "" });
    console.log("PASS 360 · 紧凑导航与更多");
  } catch (error) {
    results.push({ name: "360 · 紧凑导航与更多", ok: false, detail: String(error.message || error).slice(0, 240) });
    console.log("FAIL 360 · 紧凑导航与更多", String(error.message || error).slice(0, 180));
    await phone.screenshot({ path: join(outDir, "360-compact.png") });
  }
  await phone.close();
  await browser.close();

  const failed = results.filter(item => !item.ok);
  await writeFile("/tmp/magpie-ts-button-results.json", JSON.stringify({ results, failed: failed.length, pageErrors }, null, 2));
  console.log("SUMMARY", results.length, "checked", failed.length, "failed");
  for (const item of failed) console.log("DETAIL", item.name, item.detail);
  if (pageErrors.length) console.log("PAGE_ERRORS", pageErrors.slice(0, 8));
  if (failed.length) process.exitCode = 1;
} finally {
  for (const fn of cleanup) await fn();
  await engine.close();
  mock.closeAllConnections();
  mock.close();
}
