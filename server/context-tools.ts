import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { ContextToolRequest, ContextToolStatus } from "../shared/contracts";

const agents = ["claude", "codex", "pi"] as const;
const home = homedir();
const localBin = join(home, ".local", "bin");
const toolHome = join(home, ".local", "share", "paseo-magpie-manager");
const nodeBin = join(toolHome, "node", "bin");
const versions = { "billion-context": "0.1.219", "context-mode": "2.2.20" };
const localCommand = (name: string) => existsSync(join(localBin, name)) ? join(localBin, name) : name;

export async function contextRuntimePath(provider: string, path = process.env.PATH): Promise<string | undefined> {
  if (!agents.some(agent => agent === provider) || !existsSync(join(nodeBin, "node"))) return;
  if (!await hasScopedBackup(contextAgentName(provider))) return;
  return [nodeBin, path].filter(Boolean).join(delimiter);
}

function run(command: string, args: string[], contextAgent?: string) {
  const env = {
    ...process.env,
    PATH: [nodeBin, join(toolHome, "claude-bin"), localBin, process.env.PATH].filter(Boolean).join(delimiter),
    NO_COLOR: "1",
    ...(contextAgent && { CONTEXT_MODE_DATA_DIR: join(toolHome, "context-mode", contextAgent) }),
  };
  return new Promise<{ ok: boolean; output: string }>(resolve => {
    execFile(command, args, { env, timeout: 90_000, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      resolve({ ok: !error, output: stdout.trim() });
    });
  });
}

function contextAgentName(agent: string) {
  return agent === "claude" ? "claude-code" : agent;
}

async function hasScopedBackup(agent: string) {
  const root = join(toolHome, "context-mode", agent, "backups");
  return (await readdir(root).catch(() => [])).some(folder => existsSync(join(root, folder, "manifest.json")));
}

export function billionAgentState(output: string, agent: string): boolean | null {
  const row = output.split("\n").find(line => line.trimStart().split(/\s+/)[0] === agent)?.trim();
  if (!row) return null;
  const status = row.slice(agent.length).trimStart();
  if (/^installed\b/.test(status)) return true;
  if (/^not installed\b/.test(status)) return false;
  return null;
}

async function contextStatus(version: string): Promise<ContextToolStatus> {
  const result = await run(localCommand("context-mode"), ["doctor", "--agents", "claude-code,codex,pi", "--no-input", "--json"]);
  let rows: { id: string; status: string; reason?: string }[] = [];
  try {
    const data = JSON.parse(result.output);
    if (Array.isArray(data.agents)) rows = data.agents;
  } catch {
    return { version, agents: [], message: "无法运行 context-mode 自检，请确认主机有 Node.js 24.15 或更新版本。" };
  }
  const status: ContextToolStatus["agents"] = [];
  for (const agent of agents) {
    const name = contextAgentName(agent);
    const row = rows.find(item => item.id === name);
    const scoped = await hasScopedBackup(name);
    const on = row?.status === "PASS" ? true : /^not set up\b/i.test(row?.reason ?? "") ? false : scoped ? true : null;
    const blocked = on === null ? "自检未通过，请在主机上检查 Agent 配置。"
      : on && !scoped ? "此接入由其他方式安装，请使用原安装方式关闭。"
      : undefined;
    status.push({ agent, on, blocked });
  }
  return { version, agents: status };
}

async function status(tool: ContextToolRequest["tool"]): Promise<ContextToolStatus> {
  const command = localCommand(tool === "context-mode" ? tool : "bili");
  const detected = await run(command, ["--version"]);
  const version = detected.ok ? detected.output.split("\n")[0]?.match(/\d+\.\d+\.\d+/)?.[0] : undefined;
  if (!version) return { agents: agents.map(agent => ({ agent, on: null })) };
  if (tool === "context-mode") return contextStatus(version);
  const result = await run(command, ["plugin", "list"]);
  return { version, agents: agents.map(agent => ({ agent, on: result.ok ? billionAgentState(result.output, agent) : null })) };
}

async function change(input: Exclude<ContextToolRequest, { action: "status" }>) {
  if (input.action === "install") {
    return run(process.platform === "win32" ? "npm.cmd" : "npm", [
      "install", "--global", "--prefix", join(home, ".local"), "--ignore-scripts", "--engine-strict",
      "--no-audit", "--no-fund", `${input.tool}@${versions[input.tool]}`,
    ]);
  }
  if (input.tool === "billion-context") {
    if (input.on && input.agent === "pi") {
      return run(localCommand("pi"), ["install", `npm:billion-context@${versions[input.tool]}`]);
    }
    return run(localCommand("bili"), ["plugin", input.on ? "install" : "remove", input.agent]);
  }
  const name = contextAgentName(input.agent);
  return run(localCommand("context-mode"), ["setup", ...(input.on ? ["--agents", name] : ["--remove"]), "--yes", "--json"], name);
}

let queue = Promise.resolve();

export function manageContextTool(input: ContextToolRequest): Promise<ContextToolStatus> {
  const next = queue.then(async () => {
    const before = await status(input.tool);
    if (input.action === "status" || (input.action === "install" && before.version)) return before;
    if (input.action === "toggle") {
      const agent = before.agents.find(item => item.agent === input.agent);
      if (!before.version || !agent || agent.on === null || agent.blocked || agent.on === input.on) return before;
    }
    const result = await change(input);
    const after = await status(input.tool);
    if (!result.ok || (input.action === "toggle" && after.agents.find(item => item.agent === input.agent)?.on !== input.on)) {
      return { ...after, message: input.action === "install" ? "安装失败，请检查主机 npm 与 Node.js 版本。" : "未能验证配置变更，请重新检测。" };
    }
    return after;
  });
  queue = next.then(() => {}, () => {});
  return next;
}
