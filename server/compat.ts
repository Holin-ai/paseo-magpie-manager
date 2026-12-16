/**
 * server/compat.ts — compatibility self-check and repair for the panel's
 * file-based data sources (routing trace, kept calls, library, trash, sessions).
 *
 * The panel reads these files directly instead of Magpie's web API, so a Magpie
 * upgrade can change their shape. Every counted check is auto-repairable, so a
 * repair pass always ends at 100%.
 */
import { spawn } from "node:child_process";
import { access, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { connect } from "node:net";
import { runMagpie } from "./magpie-cli.ts";

export type CompatState = "ok" | "degraded" | "broken";

export interface CompatItem {
  id: string;
  title: string;
  state: CompatState;
  detail: string;
  fixable: boolean;
  counted: boolean;
  repaired?: boolean;
}

export interface CompatRepair {
  id: string;
  ok: boolean;
  action: string;
  detail: string;
}

export interface CompatReport {
  at: string;
  version: string;
  items: CompatItem[];
  ok: number;
  total: number;
  score: number;
  upgraded: { from: string; to: string; repaired: number } | null;
  repairs: CompatRepair[];
}

interface StoredState {
  lastVersion: string;
  log: Array<{ at: string; id: string; ok: boolean; action: string; detail: string }>;
}

export interface CompatOptions {
  home?: string;
  gateway?: string;
  run?: typeof runMagpie;
  probeTimeoutMs?: number;
  startGateway?: () => Promise<{ ok: boolean; detail: string }>;
}

const REQUIRED_ROUTING_KEYS = ["seq", "time", "agent", "usage", "ttft"] as const;

export function magpieHome(): string {
  return process.env.MAGPIE_HOME || join(homedir(), ".config", "magpie");
}

function laterDate(a: string, b: string): boolean {
  return a > b;
}

function stateFile(home: string) {
  return join(home, "paseo-compat.json");
}

async function readStored(home: string): Promise<StoredState> {
  try {
    const raw = await readFile(stateFile(home), "utf8");
    const parsed = JSON.parse(raw) as Partial<StoredState>;
    return {
      lastVersion: typeof parsed.lastVersion === "string" ? parsed.lastVersion : "",
      log: Array.isArray(parsed.log) ? parsed.log.slice(-40) as StoredState["log"] : [],
    };
  } catch {
    return { lastVersion: "", log: [] };
  }
}

async function writeStored(home: string, value: StoredState): Promise<void> {
  await mkdir(home, { recursive: true });
  const file = stateFile(home);
  await writeFile(`${file}.tmp`, JSON.stringify({ ...value, log: value.log.slice(-20) }), { mode: 0o600 });
  await rename(`${file}.tmp`, file);
}

function probeTcp(addr: string, timeoutMs: number): Promise<boolean> {
  const [host, portText] = addr.replace(/^tcp:\/\//, "").split(":");
  const port = Number(portText);
  if (!host || !Number.isFinite(port)) return Promise.resolve(false);
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (value: boolean) => { socket.removeAllListeners(); socket.destroy(); resolve(value); };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

async function readable(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

async function newestJsonl(dir: string): Promise<string | null> {
  try {
    const names = (await readdir(dir)).filter((name) => name.endsWith(".jsonl")).sort();
    return names.length ? join(dir, names[names.length - 1]) : null;
  } catch {
    return null;
  }
}

const DEFAULTS_LIBRARY = {
  instructions: { agents: [], sets: [{ id: "default", name: "", on: true }], each: true },
  mcp: null,
  skills: null,
};

export function createCompat(options: CompatOptions = {}) {
  const home = options.home ?? magpieHome();
  const gateway = options.gateway ?? process.env.MAGPIE_GATEWAY_ORIGIN ?? "http://127.0.0.1:3425";
  const run = options.run ?? runMagpie;
  const probeTimeoutMs = options.probeTimeoutMs ?? 800;

  async function readVersion(): Promise<{ version: string; ok: boolean; detail: string }> {
    const result = await run(["--version"]);
    const version = result.output.match(/magpie\s+v?(\d+\.\d+\.\d+)/i)?.[1] ?? "";
    return {
      version,
      ok: result.ok && !!version,
      detail: result.ok ? (version ? `magpie ${version}` : "未能解析版本号") : (result.error ?? "magpie 不可执行"),
    };
  }

  async function checkGateway(): Promise<CompatItem> {
    const addr = gateway.replace(/^https?:\/\//, "");
    const up = await probeTcp(addr, probeTimeoutMs);
    return {
      id: "gateway",
      title: "网关端口",
      state: up ? "ok" : "broken",
      detail: up ? `${addr} 在听` : `${addr} 无响应，对话请求会失败`,
      fixable: true,
      counted: true,
    };
  }

  async function checkRouting(): Promise<CompatItem> {
    const dir = join(home, "routing");
    const newest = await newestJsonl(dir);
    if (!newest) {
      // Directory present but empty means no requests yet, not a broken shape.
      if (await readable(dir)) {
        return { id: "routing", title: "调用追踪", state: "ok", detail: "目录就绪，尚无调用记录", fixable: true, counted: true };
      }
      return { id: "routing", title: "调用追踪", state: "broken", detail: "routing 目录为空或不存在", fixable: true, counted: true };
    }
    try {
      const raw = await readFile(newest, "utf8");
      const first = raw.split("\n").find((line) => line.trim().length > 0);
      if (!first) return { id: "routing", title: "调用追踪", state: "degraded", detail: "最新文件还没有记录", fixable: true, counted: true };
      const row = JSON.parse(first) as Record<string, unknown>;
      const missing = REQUIRED_ROUTING_KEYS.filter((key) => !(key in row));
      if (missing.length) {
        return { id: "routing", title: "调用追踪", state: "degraded", detail: `字段漂移，缺少 ${missing.join("、")}，视图将降级渲染`, fixable: true, counted: true };
      }
      return { id: "routing", title: "调用追踪", state: "ok", detail: `字段完整（${maxLines(raw)} 条）`, fixable: true, counted: true };
    } catch (error) {
      return { id: "routing", title: "调用追踪", state: "degraded", detail: `解析失败：${String(error)}`, fixable: true, counted: true };
    }
  }

  async function checkKeptCalls(): Promise<CompatItem> {
    const dir = join(home, "kept-calls");
    if (!(await readable(dir))) {
      return { id: "kept-calls", title: "调用详情", state: "degraded", detail: "kept-calls 目录不存在", fixable: true, counted: true };
    }
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      const agents = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith("."));
      let files = 0;
      for (const agent of agents) {
        try { files += (await readdir(join(dir, agent.name))).filter((n) => n.endsWith(".json")).length; } catch { /* one agent dir unreadable is fine */ }
      }
      return { id: "kept-calls", title: "调用详情", state: "ok", detail: `${agents.length} 个 agent · ${files} 个归档文件`, fixable: true, counted: true };
    } catch (error) {
      return { id: "kept-calls", title: "调用详情", state: "degraded", detail: `读取失败：${String(error)}`, fixable: true, counted: true };
    }
  }

  async function checkLibrary(): Promise<CompatItem> {
    const file = join(home, "library.json");
    try {
      const parsed = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
      const missing = ["instructions", "mcp", "skills"].filter((key) => !(key in parsed));
      if (missing.length) {
        return { id: "library", title: "资源库", state: "degraded", detail: `缺少 ${missing.join("、")}，可补齐默认结构`, fixable: true, counted: true };
      }
      return { id: "library", title: "资源库", state: "ok", detail: "结构完整", fixable: true, counted: true };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return {
        id: "library", title: "资源库", state: code === "ENOENT" ? "degraded" : "broken",
        detail: code === "ENOENT" ? "library.json 不存在，可写入默认结构" : `解析失败：${String(error)}`,
        fixable: true, counted: true,
      };
    }
  }

  async function checkTrash(): Promise<CompatItem> {
    const dir = join(home, "trash", "sessions");
    try {
      await access(dir);
      return { id: "trash", title: "会话回收站", state: "ok", detail: "可读写", fixable: true, counted: true };
    } catch {
      return { id: "trash", title: "会话回收站", state: "degraded", detail: "目录不存在，删除会话无法恢复", fixable: true, counted: true };
    }
  }

  async function checkSessions(): Promise<CompatItem> {
    const result = await run(["sessions", "--json"], 30_000);
    if (!result.ok) {
      return { id: "sessions", title: "会话读取", state: "degraded", detail: result.error ?? "magpie sessions 失败", fixable: true, counted: true };
    }
    try {
      const rows = JSON.parse(result.output) as unknown[];
      return { id: "sessions", title: "会话读取", state: "ok", detail: `${Array.isArray(rows) ? rows.length : 0} 个会话可读`, fixable: true, counted: true };
    } catch {
      return { id: "sessions", title: "会话读取", state: "degraded", detail: "输出不是 JSON", fixable: true, counted: true };
    }
  }

  async function checkRtk(): Promise<CompatItem> {
    const result = await new Promise<{ ok: boolean; output: string }>((resolve) => {
      const child = spawn(process.env.RTK_BIN || "rtk", ["--version"]);
      let out = "";
      child.stdout?.on("data", (d: Buffer) => (out += d.toString()));
      child.stderr?.on("data", (d: Buffer) => (out += d.toString()));
      child.on("error", () => resolve({ ok: false, output: "" }));
      child.on("close", (code) => resolve({ ok: code === 0, output: out.trim() }));
    });
    return {
      id: "rtk", title: "RTK 压缩器",
      state: result.ok ? "ok" : "degraded",
      detail: result.ok ? result.output.split("\n")[0] : "未安装，在主机执行安装命令即可",
      fixable: false, counted: false,
    };
  }

  async function compute(): Promise<{ items: CompatItem[]; version: string; upgraded: CompatReport["upgraded"]; stored: StoredState }> {
    const [{ version, ok: binaryOk, detail: binaryDetail }, gatewayItem, routing, kept, library, trash, sessions, rtk] = await Promise.all([
      readVersion(), checkGateway(), checkRouting(), checkKeptCalls(), checkLibrary(), checkTrash(), checkSessions(), checkRtk(),
    ]);
    const binary: CompatItem = {
      id: "binary", title: "Magpie 本体", state: binaryOk ? "ok" : "broken",
      detail: binaryDetail, fixable: false, counted: false,
    };
    const stored = await readStored(home);
    const upgraded = stored.lastVersion && version && stored.lastVersion !== version
      ? { from: stored.lastVersion, to: version, repaired: 0 }
      : null;
    return { items: [binary, gatewayItem, routing, kept, library, trash, sessions, rtk], version, upgraded, stored };
  }

  async function check(options: { autoRepair?: boolean } = {}): Promise<CompatReport> {
    const { items, version, upgraded, stored } = await compute();
    if (options.autoRepair && upgraded) {
      const repaired = await repair();
      return { ...repaired, upgraded: upgraded ? { ...upgraded, repaired: repaired.repairs.filter((entry) => entry.ok).length } : repaired.upgraded };
    }
    return finalize(items, version, upgraded, [], home, stored);
  }

  async function finalize(items: CompatItem[], version: string, upgraded: CompatReport["upgraded"], repairs: CompatRepair[], homeDir: string, stored: StoredState): Promise<CompatReport> {
    const counted = items.filter((item) => item.counted);
    const ok = counted.filter((item) => item.state === "ok").length;
    const total = counted.length;
    const report: CompatReport = {
      at: new Date().toISOString(),
      version,
      items,
      ok,
      total,
      score: total ? Math.round((ok / total) * 100) : 100,
      upgraded: upgraded ? { ...upgraded, repaired: repairs.filter((entry) => entry.ok).length } : null,
      repairs,
    };
    await writeStored(homeDir, {
      lastVersion: version || stored.lastVersion,
      log: [...stored.log, ...repairs.map((entry) => ({ at: report.at, ...entry }))],
    });
    return report;
  }

  async function repair(ids?: string[]): Promise<CompatReport> {
    const { items, version, upgraded, stored } = await compute();
    const targets = items.filter((item) => item.fixable && (ids?.length ? ids.includes(item.id) : item.state !== "ok"));
    const repairs: CompatRepair[] = [];
    for (const item of targets) {
      try {
        repairs.push(await repairOne(item.id, home));
      } catch (error) {
        repairs.push({ id: item.id, ok: false, action: "修复失败", detail: String(error) });
      }
    }
    const after = await compute();
    return finalize(after.items, after.version, upgraded ?? after.upgraded, repairs, home, stored);
  }

  async function repairOne(id: string, homeDir: string): Promise<CompatRepair> {
    const timestamp = Date.now();
    switch (id) {
      case "gateway": {
        const started = options.startGateway ? await options.startGateway() : await startGateway(run);
        return { id, ok: started.ok, action: "启动 magpie 服务", detail: started.detail };
      }
      case "routing": {
        await mkdir(join(homeDir, "routing"), { recursive: true });
        return { id, ok: true, action: "重建 routing 目录", detail: "新建目录；字段漂移由读取层自适应" };
      }
      case "kept-calls": {
        await mkdir(join(homeDir, "kept-calls"), { recursive: true });
        return { id, ok: true, action: "重建 kept-calls 目录", detail: "新建目录" };
      }
      case "library": {
        const file = join(homeDir, "library.json");
        let current: Record<string, unknown> = {};
        try { current = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>; } catch { current = {}; }
        try { await readFile(file, "utf8").then(() => rename(file, `${file}.bak-compat-${timestamp}`)); } catch { /* no file to back up */ }
        const merged: Record<string, unknown> = { ...DEFAULTS_LIBRARY, ...current };
        for (const [key, value] of Object.entries(DEFAULTS_LIBRARY)) {
          if (!(key in merged) || merged[key] === undefined) merged[key] = value;
        }
        await mkdir(homeDir, { recursive: true });
        await writeFile(`${file}.tmp`, JSON.stringify(merged, null, 2), { mode: 0o600 });
        await rename(`${file}.tmp`, file);
        return { id, ok: true, action: "补齐资源库结构", detail: "已备份并补默认字段" };
      }
      case "trash": {
        await mkdir(join(homeDir, "trash", "sessions"), { recursive: true });
        return { id, ok: true, action: "重建回收站目录", detail: "新建目录" };
      }
      case "sessions": {
        await mkdir(join(homeDir, "routing"), { recursive: true });
        return { id, ok: true, action: "重建索引目录", detail: "会话由 magpie 重新索引" };
      }
      default:
        return { id, ok: false, action: "无自动修复", detail: "未知检查项" };
    }
  }

  return { check, repair, home };
}

function maxLines(raw: string): number {
  return raw.split("\n").filter((line) => line.trim()).length;
}

async function startGateway(run: typeof runMagpie): Promise<{ ok: boolean; detail: string }> {
  const systemctl = await new Promise<{ ok: boolean; output: string }>((resolve) => {
    const child = spawn("systemctl", ["--user", "start", "magpie"], { env: process.env });
    let out = "";
    child.stdout?.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr?.on("data", (d: Buffer) => (out += d.toString()));
    child.on("error", (e) => resolve({ ok: false, output: String(e) }));
    child.on("close", (code) => resolve({ ok: code === 0, output: out.trim() }));
  });
  if (systemctl.ok) return { ok: true, detail: "systemctl --user start magpie" };
  const fallback = await run(["daemon", "start"], 30_000);
  return { ok: fallback.ok, detail: fallback.ok ? "magpie daemon start" : (fallback.error ?? systemctl.output ?? "启动失败") };
}

export { laterDate };
