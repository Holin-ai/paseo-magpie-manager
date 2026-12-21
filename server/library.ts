import {
  readdir,
  readFile,
  stat,
  rename,
  mkdir,
  lstat,
  copyFile,
  chmod,
  unlink,
} from "node:fs/promises";
import { join, isAbsolute, dirname, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  agentHome,
  pathFor,
  load,
  save,
  label,
  data,
  runtimeEnv,
  type Row,
} from "./runtime.ts";
import { installed, definitions, locate } from "./agents.ts";
import { scanLocalSkills } from "./local-skills.ts";
const file = pathFor("library");
const skillDir = (name: string) => join(data, "skills", label(name));
const exec = promisify(execFile);
export async function snapshot() {
  const lib = await load<Row>(file, {});
  return {
    instructions: {
      agents: [],
      sets: [{ id: "default", name: "默认", text: "", active: true }],
      extra: {},
      ...lib.instructions,
    },
    skills: lib.skills ?? [],
    servers: lib.servers ?? [],
    mcp: lib.servers ?? [],
    hooks: lib.hooks ?? [],
    subagents: lib.subagents ?? [],
  } as Row;
}
const exists = async (p: string) => !!(await lstat(p).catch(() => null));
async function backup(p: string) {
  if (!(await exists(p))) return;
  const dest = join(data, "backups", randomUUID(), basename(p));
  await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
  await rename(p, dest);
}
async function files(root: string) {
  const names: string[] = [];
  let total = 0;
  async function walk(prefix: string, depth: number) {
    if (depth > 12) throw Error("技能目录太深");
    for (const f of await readdir(join(root, prefix), {
      withFileTypes: true,
    })) {
      if (f.name === ".git" || f.name === "node_modules") continue;
      const path = join(prefix, f.name);
      if (f.isDirectory()) {
        await walk(path, depth + 1);
        continue;
      }
      if (!f.isFile()) throw Error("技能中包含链接或特殊文件");
      total += (await stat(join(root, path))).size;
      if (total > 32 << 20 || names.length >= 1000) throw Error("技能目录过大");
      names.push(path);
    }
  }
  await walk("", 0);
  return names;
}
async function copySkill(src: string, dest: string) {
  const entries = await files(src);
  if (!entries.includes("SKILL.md")) throw Error("找不到 SKILL.md");
  const tmp = join(dirname(dest), ".skill-" + randomUUID());
  for (const name of entries) {
    const to = join(tmp, name);
    await mkdir(dirname(to), { recursive: true, mode: 0o700 });
    await copyFile(join(src, name), to);
    await chmod(to, (await stat(join(src, name))).mode & 0o100 ? 0o700 : 0o600);
  }
  await backup(dest);
  await rename(tmp, dest);
}
const selected = (lib: Row, kind: string, id: string): Row[] =>
  lib[kind].filter((v: Row) => v.agents?.includes(id));
export async function applyLibrary(lib: Row) {
  const old = await snapshot();
  for (const [id, [, folder, note, mcp]] of Object.entries(definitions)) {
    const base = join(agentHome, folder);
    const prev = old.instructions;
    const current = lib.instructions;
    if (prev.agents.includes(id) || current.agents.includes(id)) {
      const path = join(base, note);
      const original = await readFile(path, "utf8").catch((e) => {
        if (e.code === "ENOENT") return "";
        throw e;
      });
      const keep = original.replace(
        /<!-- magpie-ts:start -->[\s\S]*?<!-- magpie-ts:end -->\n?/g,
        "",
      );
      const body = [
        current.sets.find((s: Row) => s.active)?.text,
        current.extra?.[id],
      ]
        .filter(Boolean)
        .join("\n");
      await save(
        path,
        keep +
          (current.agents.includes(id)
            ? `${keep && !keep.endsWith("\n") ? "\n" : ""}<!-- magpie-ts:start -->\n${body}\n<!-- magpie-ts:end -->\n`
            : ""),
      );
    }
    const before = selected(old, "servers", id),
      after = selected(lib, "servers", id);
    if (mcp && (before.length || after.length)) {
      const path = join(agentHome, mcp);
      const config = await load<Row>(path, {});
      const entries = (config[id === "opencode" ? "mcp" : "mcpServers"] ??= {});
      for (const s of before) delete entries[s.name];
      for (const s of after) {
        if (Object.hasOwn(entries, s.name))
          throw Error(`已有同名 MCP ${s.name}`);
        const local = s.transport === "stdio";
        entries[label(s.name)] =
          id === "opencode"
            ? local
              ? {
                  type: "local",
                  command: [s.command, ...(s.args ?? [])],
                  environment: s.env,
                }
              : { type: "remote", url: s.url, headers: s.headers }
            : local
              ? {
                  type: "stdio",
                  command: s.command,
                  args: s.args ?? [],
                  env: s.env ?? {},
                }
              : { type: s.transport, url: s.url, headers: s.headers ?? {} };
      }
      await save(path, config);
      if (id === "claude") await save(join(base, ".claude.json"), config);
    }
    const prevSkills = selected(old, "skills", id),
      skills = selected(lib, "skills", id);
    for (const v of prevSkills)
      if (!skills.some((s) => s.name === v.name))
        await backup(join(base, "skills", label(v.name)));
    for (const v of skills) {
      const dest = join(base, "skills", label(v.name));
      if (
        !prevSkills.some(
          (s) => s.name === v.name && s.revision === v.revision,
        ) ||
        !(await exists(dest))
      )
        await copySkill(skillDir(v.name), dest);
    }
    if (id !== "claude") continue;
    for (const v of selected(old, "subagents", id))
      if (!selected(lib, "subagents", id).some((s) => s.name === v.name))
        await backup(join(base, "agents", label(v.name) + ".md"));
    for (const s of selected(lib, "subagents", id))
      await save(
        join(base, "agents", label(s.name) + ".md"),
        `---\nname: ${JSON.stringify(s.name)}\ndescription: ${JSON.stringify(s.description || s.name)}\n---\n${s.prompt || ""}\n`,
      );
    const prevHooks = selected(old, "hooks", id),
      hooks = selected(lib, "hooks", id);
    if (prevHooks.length || hooks.length) {
      const path = join(base, "settings.json");
      const config = await load<Row>(path, {});
      config.hooks ??= {};
      for (const k of Object.keys(config.hooks))
        config.hooks[k] = config.hooks[k].filter(
          (r: Row) =>
            !r.hooks?.some((h: Row) =>
              h.statusMessage?.startsWith("Magpie TS · "),
            ),
        );
      for (const h of hooks) {
        const event: Record<string, string> = {
          "turn-end": "Stop",
          "before-tool": "PreToolUse",
          "after-tool": "PostToolUse",
          "session-start": "SessionStart",
          prompt: "UserPromptSubmit",
        };
        const key = event[h.event] ?? label(h.event);
        (config.hooks[key] ??= []).push({
          matcher: h.matcher || "",
          hooks: [
            {
              type: "command",
              command: h.command,
              timeout: h.timeout || 30,
              statusMessage: "Magpie TS · " + h.name,
            },
          ],
        });
      }
      await save(path, config);
    }
  }
  await save(file, { ...lib, mcp: lib.servers });
  return { ok: true };
}
const rtkAgents = new Set(["claude", "pi", "codex"]);

// Read the actual private-home integration, not a stale copy of the last toggle.
async function rtkEnabled(id: string): Promise<boolean> {
  if (id === "pi")
    return exists(join(agentHome, ".pi/agent/extensions/rtk.ts"));
  if (id !== "claude" && id !== "codex") return false;
  const file = id === "codex" ? ".codex/hooks.json" : ".claude/settings.json";
  const config = await load<Row>(join(agentHome, file), {});
  const hook = new RegExp(`(?:^|[/\\\\])rtk\\s+hook\\s+${id}(?:\\s|$)`);
  return Object.values(config.hooks ?? {}).some(
    (groups) => Array.isArray(groups) && groups.some(
      (group) => Array.isArray(group?.hooks) && group.hooks.some(
        (entry: Row) => hook.test(entry?.command ?? ""),
      ),
    ),
  );
}

async function rtk(path: string, b: Row) {
  const bin = await locate("rtk");
  const opts = { cwd: agentHome, env: runtimeEnv(), timeout: 10000 };
  if (path !== "library/rtk") throw Error("请使用 RTK 官网的安装或升级方式");
  const version = bin
    ? (await exec(bin, ["--version"], opts)).stdout.trim().replace(/^rtk\s+/i, "")
    : "";
  const agents = await installed();
  const oldCodex = /^0\.\d+\./.test(version) && Number(version.split(".")[1]) < 50;
  if (b.agent !== undefined) {
    if (!bin || !rtkAgents.has(b.agent) || !agents.some(a => a.id === b.agent) || typeof b.on !== "boolean")
      throw Error("该 Agent 暂无法使用 RTK");
    if (b.agent === "codex" && b.on && oldCodex)
      throw Error("Codex 需要 RTK 0.50 或更高版本。");
    if ((await rtkEnabled(b.agent)) !== b.on) {
      // Codex has its own CLI switch and rejects --auto-patch.
      const args = b.agent === "codex" ? ["--codex"] : ["--agent", b.agent];
      if (!b.on) args.push("--uninstall");
      else if (b.agent !== "codex") args.push("--auto-patch");
      await exec(bin, ["init", "-g", ...args], opts);
      if ((await rtkEnabled(b.agent)) !== b.on)
        throw Error("RTK 配置未生效，请重新检测。");
    }
  }
  return {
    path: bin,
    version,
    agents: await Promise.all(agents.map(async ({id, name, icon}) => ({
      id, name, icon,
      on: await rtkEnabled(id),
      noHook: !rtkAgents.has(id),
      blocked: id === "codex" && oldCodex ? "Codex 需要 RTK 0.50 或更高版本。" : undefined,
    }))),
  };
}
async function candidates(source: string) {
  if (!isAbsolute(source)) throw Error("请选择已下载到主机的技能目录");
  const found: Row[] = [];
  const dirs = (await exists(join(source, "SKILL.md")))
    ? [""]
    : (await readdir(source, { withFileTypes: true }))
        .filter((e) => e.isDirectory() && !e.name.startsWith("."))
        .map((e) => e.name);
  for (const path of dirs) {
    const dir = join(source, path),
      f = join(dir, "SKILL.md");
    if (!(await exists(f))) continue;
    const info = await lstat(f);
    if (!info.isFile() || info.size > 2 << 20) continue;
    const text = await readFile(f, "utf8");
    const name = label(
      /^name:\s*['"]?([^'"\n]+?)['"]?\s*$/m.exec(text)?.[1] || basename(dir),
    );
    found.push({
      name,
      path,
      description: /^description:\s*(.*)$/m.exec(text)?.[1] ?? "",
    });
  }
  return found;
}
export async function library(path: string, q: URLSearchParams, b: Row) {
  if (path.startsWith("library/rtk")) return rtk(path, b);
  const lib = await snapshot(),
    agents = await installed();
  const [, kind, op] = path.split("/");
  const scanned = async () =>
    (await scanLocalSkills(agentHome)).items.filter(
      (v) => !lib.skills.some((s: Row) => s.name === v.name),
    );
  if (path === "library") {
    const foundSkills = await scanned();
    const hooks = agents.map((a) => ({
      ...a,
      no: a.id !== "claude" ? "暂不支持" : "",
    }));
    return {
      ...lib,
      agents,
      hookAgents: hooks,
      subagentAgents: hooks,
      foundSkills,
      foundServers: [],
      instructions: {
        ...lib.instructions,
        agents: agents.map((a) => ({
          agent: a.id,
          name: a.name,
          on: lib.instructions.agents.includes(a.id),
          path: definitions[a.id][2],
          extra: lib.instructions.extra?.[a.id] || "",
        })),
      },
    };
  }
  if (kind === "instructions") {
    const instr = lib.instructions;
    if (b.create)
      instr.sets.push({ id: label(b.create.id), name: b.create.name });
    for (const s of instr.sets)
      if (b.texts) {
        s.active = Object.hasOwn(b.texts, s.id);
        if (s.active) s.text = String(b.texts[s.id]);
      }
    if (b.agents) instr.agents = b.agents;
    if (b.extra) instr.extra = b.extra;
    return applyLibrary(lib);
  }
  if (kind === "skill" || path === "library/skills/save") {
    const name = label(q.get("name") || b.name);
    const root = skillDir(name);
    const entry = lib.skills.find((v: Row) => v.name === name);
    if (!entry) throw Error("技能不存在");
    const list = await files(root),
      f = q.get("file") || b.file || "SKILL.md";
    if (!list.includes(f)) throw Error("文件不在技能目录");
    const dest = join(root, f);
    const text = await readFile(dest, "utf8");
    if (kind === "skill") return { text, files: list };
    if (text !== b.was) throw Error("文件已修改，请刷新");
    await save(dest, String(b.text));
    entry.edited = true;
    entry.revision = randomUUID();
    return applyLibrary(lib);
  }
  if (
    kind === "skills" &&
    [
      "probe",
      "install",
      "import",
      "import-all",
      "update",
      "remove-found",
    ].includes(op)
  ) {
    const add = async (name: string, src: string) => {
      label(name);
      const previous = lib.skills.find((s: Row) => s.name === name);
      if (previous && op !== "update") throw Error("技能已安装");
      await copySkill(src, skillDir(name));
      const item = {
        name,
        source: src,
        revision: randomUUID(),
        agents: previous?.agents ?? b.agents ?? [],
        edited: false,
      };
      if (previous) Object.assign(previous, item);
      else lib.skills.push(item);
    };
    if (op === "probe" || op === "install") {
      const list = await candidates(b.source);
      if (op === "probe")
        return {
          candidates: list.map((v) => ({
            ...v,
            have: lib.skills.some((s: Row) => s.name === v.name),
          })),
        };
      for (const path of b.paths) {
        const match = list.find((v) => v.path === path);
        if (!match) throw Error("技能路径已变更");
        await add(match.name, join(b.source, path));
      }
    } else if (op === "update") {
      const item = lib.skills.find((v: Row) => v.name === b.name);
      if (!item?.source || (item.edited && !b.replace))
        throw Error("请确认技能来源及覆盖选项");
      await add(b.name, item.source);
    } else {
      const found = await scanned();
      for (const name of b.names ??
        (op === "import-all" ? found.map((v) => v.name) : [b.name])) {
        const v = found.find((s) => s.name === name);
        if (!v) throw Error("找不到技能");
        if (op === "remove-found") await backup(v.path);
        else await add(name, v.path);
      }
    }
    return applyLibrary(lib);
  }
  const rows: Row[] = lib[kind];
  const v = b.server || b.hook || b.subagent;
  const name = label(b.old || v?.name || b.name);
  const index = rows.findIndex((s) => s.name === name);
  if (op === "save") {
    const incoming = { ...v, name: label(v.name) };
    if (rows.some((s, i) => i !== index && s.name === incoming.name))
      throw Error("资源同名");
    if (index >= 0) rows[index] = incoming;
    else rows.push(incoming);
  } else if (index === -1) throw Error("资源不存在");
  else if (op === "agents") rows[index].agents = b.agents;
  else if (op === "remove") rows.splice(index, 1);
  else throw Error("暂不支持此资源操作");
  return applyLibrary(lib);
}
