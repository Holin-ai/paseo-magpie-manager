import { join } from "node:path";
import { homedir } from "node:os";
import { readFile, readdir, stat } from "node:fs/promises";
import type { LocalResources } from "../shared/contracts.ts";
import { parseConfig } from "./parsers.ts";
import type { Row } from "./runtime.ts";
const claude = ["settings.json", "settings.local.json", ".claude.json"];
const pi = ["mcp.json", "mcp-adapter.json"];
const notes = [
  "AGENTS.md",
  "AGENTS.MD",
  "CLAUDE.md",
  "CLAUDE.MD",
  "AGENTS.override.md",
];
type Location = [string, string, string[], string[]];
const roots: Location[] = [
  ["claude", ".claude", claude, ["CLAUDE.md"]],
  ["pi", ".pi/agent", pi, notes],
  [
    "codex",
    ".codex",
    ["config.toml", "hooks.json"],
    ["AGENTS.md", "AGENTS.override.md"],
  ],
  [
    "opencode",
    ".config/opencode",
    ["opencode.json", "opencode.jsonc"],
    ["AGENTS.md"],
  ],
  ["gemini", ".gemini", ["settings.json"], ["GEMINI.md"]],
  ["antigravity", ".gemini/config", ["mcp_config.json"], ["GEMINI.md"]],
  ["qwen", ".qwen", ["settings.json"], ["QWEN.md"]],
  ["cursor", ".cursor", ["mcp.json", "hooks.json"], []],
  ["hermes", ".hermes", ["config.yaml"], ["SOUL.md"]],
  ["droid", ".factory", ["mcp.json", "settings.json"], ["AGENTS.md"]],
];
export async function scanLocalResources(
  home = homedir(),
): Promise<LocalResources> {
  const result: LocalResources = { items: [], skipped: 0 };
  const items = result.items;
  function skipped(e: any) {
    if (e.code !== "ENOENT") result.skipped++;
  }
  const list = async (path: string) =>
    readdir(join(home, path), { withFileTypes: true }).catch((e) => {
      skipped(e);
      return [];
    });
  async function file(path: string) {
    try {
      const info = await stat(join(home, path));
      if (info.isFile()) return info.size;
      result.skipped++;
    } catch (e) {
      skipped(e);
    }
    return 0;
  }
  async function config(agent: string, path: string) {
    const size = await file(path);
    if (!size) return;
    if (size > 8 << 20) {
      result.skipped++;
      return;
    }
    const base = { agent, file: "~/" + path };
    try {
      const d = parseConfig(
        path,
        (await readFile(join(home, path), "utf8")).trim(),
      ) as Row;
      for (const servers of [
        d?.mcpServers,
        d?.mcp_servers,
        d?.mcp?.servers ?? d?.mcp,
        d?.context_servers,
      ]) {
        for (const [name, v] of Object.entries<Row>(servers ?? {})) {
          if (!v || !name) continue;
          const transport =
            v.type === "sse" || v.transport === "sse"
              ? "SSE"
              : v.command || ["local", "stdio"].includes(v.type)
                ? "stdio"
                : v.url || v.httpUrl || v.serverUrl || v.type === "remote"
                  ? "HTTP"
                  : null;
          if (transport)
            items.push({
              ...base,
              kind: "servers",
              name,
              transport,
              disabled: v.enabled === false || v.disabled === true,
            });
        }
      }
      for (const [name, rules] of Object.entries(d?.hooks ?? {}))
        if (Array.isArray(rules)) {
          const count = rules.reduce(
            (n, r) =>
              n + (Array.isArray(r?.hooks) ? r.hooks.length : Number(!!r)),
            0,
          );
          if (count)
            items.push({
              ...base,
              kind: "hooks",
              name,
              count,
              disabled: d.disableAllHooks === true,
            });
        }
    } catch {
      result.skipped++;
    }
  }
  const locations = [...roots];
  for (const folder of [".claude", ".pi"])
    for (const dir of await list(folder)) {
      if (
        !dir.isDirectory() ||
        dir.name.startsWith(".") ||
        [
          "node_modules",
          "agent",
          "plugins",
          "projects",
          "skills",
          "agents",
        ].includes(dir.name)
      )
        continue;
      const base = join(folder, dir.name);
      if (folder === ".pi") locations.push(["pi", base, pi, notes]);
      else if (await file(join(base, ".claude.json")))
        locations.push(["claude", base, claude, ["CLAUDE.md"]]);
    }
  for (const [agent, path] of [
    ["claude", ".claude.json"],
    ["shared", ".agents/mcp.json"],
    ["shared", ".config/mcp/mcp.json"],
    ["windsurf", ".codeium/windsurf/mcp_config.json"],
    ["zed", ".config/zed/settings.json"],
  ])
    await config(agent, path);
  for (const [agent, base, configs, docs] of locations) {
    for (const name of configs) await config(agent, join(base, name));
    for (const name of docs) {
      const path = join(base, name);
      if (await file(path))
        items.push({ agent, file: "~/" + path, kind: "instructions", name });
    }
    for (const { name } of await list(join(base, "agents"))) {
      if (
        name.startsWith(".") ||
        !(name.endsWith(".md") || (agent === "codex" && name.endsWith(".toml")))
      )
        continue;
      const path = join(base, "agents", name);
      if (await file(path))
        items.push({
          agent,
          file: "~/" + path,
          kind: "subagents",
          name: name.replace(/\.[^.]+$/, ""),
        });
    }
  }
  items.sort(
    (a, b) =>
      a.agent.localeCompare(b.agent) ||
      a.name.localeCompare(b.name) ||
      a.file.localeCompare(b.file),
  );
  return result;
}
