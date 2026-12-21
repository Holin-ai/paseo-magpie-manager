import { relocate } from "./relocate.ts";
import { homedir } from "node:os";
import { join, relative, dirname, resolve, basename } from "node:path";
import {
  stat,
  open,
  realpath,
  readFile,
  readdir,
  mkdir,
  rename,
  unlink,
} from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import {
  agentHome,
  pathFor,
  save,
  load,
  data,
  label,
  type Row,
} from "./runtime.ts";
import { installed } from "./agents.ts";
import { gatewayFolder, isContextBlock } from "./gateway-sessions.ts";
const dirs: Record<string, string> = {
  claude: ".claude/projects",
  pi: ".pi/agent/sessions",
  codex: ".codex/sessions",
};
const trashDir = join(data, "trash/sessions");
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
async function readSession(agent: string, file: string, preview = false) {
  const info = await stat(file);
  if (info.size > 32 << 20) return;
  let raw: string;
  if (preview && info.size > 65536) {
    const handle = await open(file, "r");
    try {
      const {buffer, bytesRead} = await handle.read(Buffer.alloc(65536), 0, 65536, 0);
      raw = buffer.toString("utf8", 0, bytesRead);
    } finally {
      await handle.close();
    }
  } else raw = await readFile(file, "utf8");
  const lines: Row[] = [];
  for (const text of raw.split("\n")) {
    try {
      if (text.trim()) lines.push(JSON.parse(text));
    } catch {}
  }
  const head = lines.find(
    (x) => x?.type === "session" || x?.sessionId || x?.type === "session_meta",
  );
  if (!head) return;
  const id = String(
    head.sessionId || head.id || head.payload?.id || basename(file, ".jsonl"),
  );
  if (!/^[\w-]+$/.test(id)) return;
  const parts: Row[] = [];
  const useEvents = agent === "codex" && !lines.some(row =>
    row?.type === "response_item" && ["user", "assistant"].includes(row.payload?.role));
  for (const row of lines) {
    // Claude's request snapshot repeats the prompt and includes injected context.
    if (row?.type === "api-request-blob" || row?.isMeta) continue;
    const m = row?.message ?? row?.payload;
    if (useEvents && row?.type === "event_msg" && typeof m?.message === "string" &&
        ["user_message", "agent_message"].includes(m.type)) {
      parts.push({ role: m.type === "user_message" ? "user" : "assistant", kind: "text", text: m.message });
      continue;
    }
    if (!m?.role || ["developer", "system"].includes(m.role) || row.type === "event_msg") continue;
    for (const item of Array.isArray(m.content) ? m.content : [m.content]) {
      const text =
        typeof item === "string" ? item : (item?.text ?? item?.thinking);
      if (typeof text === "string" && !(m.role === "user" && isContextBlock(text)))
        parts.push({
          role: m.role,
          kind: item?.type || "text",
          text,
          model: m.model,
        });
    }
  }
  const title = String(parts.find((p) => p.role === "user")?.text || id).slice(
    0,
    120,
  );
  const resume =
    agent === "claude"
      ? `CLAUDE_CONFIG_DIR=${quote(join(agentHome, ".claude"))} claude --resume ${quote(id)}`
      : agent === "pi"
        ? `PI_CODING_AGENT_DIR=${quote(join(agentHome, ".pi/agent"))} pi --session ${quote(file)}`
        : `CODEX_HOME=${quote(join(agentHome, ".codex"))} codex resume ${quote(id)}`;
  return {
    agent,
    id,
    title,
    resume,
    path: file,
    cwd: lines.find((row) => row?.cwd)?.cwd || head.payload?.cwd || "",
    start: head.timestamp,
    last: info.mtime.toISOString(),
    size: info.size,
    transcript: true,
    messages: preview && info.size > 65536 ? undefined : parts.length,
    parts,
    deletable: agent === "gateway" || Date.now() - info.mtimeMs > 60000,
    ...(agent === "gateway" && {
      gateway: true,
      resume: undefined,
      provider: head.provider,
      originAgent: head.originAgent,
      cut: head.cut,
    }),
  };
}
async function rowsFor(agent: string, host: boolean, target: string, preview: boolean) {
  const items: Row[] = [];
  const root = agent === "gateway" ? gatewayFolder : join(host ? homedir() : agentHome, dirs[agent]);
  if (await realpath(root).catch(() => "") !== root) return items;
  const files: {file: string; modified: number; hostId?: string}[] = [];
  async function scan(dir: string, level: number) {
    if (level > 6) return;
    for (const ent of await readdir(dir, { withFileTypes: true }).catch(
      () => [],
    )) {
      const file = join(dir, ent.name);
      if (ent.isDirectory() && ent.name !== "subagents")
        await scan(file, level + 1);
      else if (ent.isFile() && ent.name.endsWith(".jsonl")) {
        const hostId = host ? "host:" + createHash("sha256").update(file).digest("hex") : undefined;
        if (host && target && hostId !== target) continue;
        const modified = host && preview ? (await stat(file).catch(() => null))?.mtimeMs ?? 0 : 0;
        files.push({ file, modified, hostId });
      }
    }
  }
  await scan(root, 0);
  if (host && preview) files.sort((a,b) => b.modified - a.modified);
  for (const {file, hostId} of files) {
    if (host && preview && items.length >= 200) break;
    if (agent === "gateway" && target && file !== join(root, target + ".jsonl")) continue;
    const item = await readSession(agent, file, host && preview).catch(() => null);
    if (!item || (target && (hostId ?? item.id) !== target)) continue;
    if (preview) item.parts = [];
    items.push(host ? { ...item, id: hostId, read_only: true, deletable: false, resume: undefined } : item);
    if (target) break;
  }
  return items;
}
export async function sessions(path: string, q: URLSearchParams, b: Row) {
  const cfg = await load<Row>(pathFor("session-options"), { reads: {} });
  cfg.reads ??= {};
  cfg.hostReads ??= {};
  const agents = (await installed()).filter((a) => dirs[a.id]);
  const trash = await load<Row[]>(pathFor("trash"), []);
  const saveTrash = () => save(pathFor("trash"), trash);
  if (path === "sessions/reads" || path === "sessions/recording") {
    if (path.endsWith("reads")) {
      for (const [id, on] of Object.entries(b.agents ?? {}))
        if (Object.hasOwn(dirs, id)) cfg.reads[id] = on === true;
      for (const [id, on] of Object.entries(b.hostAgents ?? {}))
        if (Object.hasOwn(dirs, id)) cfg.hostReads[id] = on === true;
    } else cfg.recording = b.on === true;
    await save(pathFor("session-options"), cfg);
    return { ok: true };
  }
  if (path === "sessions/purge" || path === "sessions/restore") {
    const keys: string[] =
      b.all === true ? trash.map((t) => t.key) : (b.keys ?? [b.key]);
    if (
      !Array.isArray(keys) ||
      keys.some((k) => !trash.some((t) => t.key === k))
    )
      throw Error("会话条目已失效");
    for (const key of new Set(keys)) {
      const i = trash.findIndex((t) => t.key === key),
        t = trash[i];
      const file = join(trashDir, label(key));
      if (path.endsWith("restore")) {
        const dest = resolve(agentHome, t.original);
        if (
          !dest.startsWith(agentHome + "/") ||
          (await stat(dest).catch(() => null))
        )
          throw Error("恢复路径冲突");
        await mkdir(dirname(dest), { recursive: true });
        await rename(file, dest);
      } else await unlink(file);
      trash.splice(i, 1);
      await saveTrash();
    }
    return { purged: keys };
  }
  const agent = q.get("agent") || b.agent || "";
  const preview = path === "sessions/manage" || path === "sessions";
  const target = String(q.get("id") || b.id || "");
  const hostTarget = target.startsWith("host:");
  const sources: Promise<Row[]>[] = [];
  for (const a of agents) {
    if (agent && a.id !== agent) continue;
    if (!hostTarget && cfg.reads[a.id] !== false)
      sources.push(rowsFor(a.id, false, target, preview));
    // Only an explicit read for this agent can touch host history. Never pass
    // host files to the trash, migration, carry or export operations.
    if (agent === a.id && cfg.hostReads[a.id] === true &&
        (preview || (hostTarget && path === "sessions/transcript")))
      sources.push(rowsFor(a.id, true, target, preview));
  }
  if (agent === "gateway") sources.push(rowsFor(agent, false, target, preview));
  const list = (await Promise.all(sources)).flat().sort((a,b) => b.last.localeCompare(a.last));
  const summary = ({ parts, ...s }: Row) => ({
    ...s,
    carry: s.read_only || s.gateway ? [] : agents
      .filter((a) => a.id !== s.agent)
      .map((a) => ({ agent: a.id, convert: true })),
  });
  if (path === "sessions/delete") {
    const deleted: string[] = [],
      refused: Row[] = [];
    await mkdir(trashDir, { recursive: true, mode: 0o700 });
    for (const id of new Set<string>(b.ids)) {
      const s = list.find((s) => s.id === id);
      if (
        !s ||
        !s.deletable ||
        (!s.gateway && Date.now() - (await stat(s.path)).mtimeMs < 60000)
      ) {
        refused.push({
          id,
          active: !!s,
          error: s ? "会话近期有活动，暂不可删除" : "会话不存在或未开启读取",
        });
        continue;
      }
      const key = randomUUID();
      await rename(s.path, join(trashDir, key));
      trash.push({
        key,
        agent,
        gateway: s.gateway,
        id,
        title: s.title,
        cwd: s.cwd,
        deleted: new Date().toISOString(),
        size: s.size,
        original: relative(agentHome, s.path),
      });
      try {
        await saveTrash();
      } catch (e) {
        await rename(join(trashDir, key), s.path);
        throw e;
      }
      deleted.push(id);
    }
    return { deleted, refused };
  }
  const markdown = (s: Row) =>
    s.parts.map((p: Row) => `## ${p.role}\n\n${p.text}`).join("\n\n");
  if (path === "sessions/search") {
    const query = (q.get("q") || "").toLowerCase();
    const hits = list
      .filter((s) => markdown(s).toLowerCase().includes(query))
      .map(summary);
    return { hits, sessions: hits };
  }
  if (
    [
      "sessions/export",
      "sessions/transcript",
      "sessions/markdown",
      "sessions/carry",
      "sessions/terminal",
    ].includes(path)
  ) {
    const s = list.find((s) => s.id === (q.get("id") || b.id));
    if (!s) throw Error("会话不存在或未开启读取");
    if (path.endsWith("transcript")) return { parts: s.parts, cut: s.cut };
    if (path.endsWith("markdown")) return markdown(s);
    if (s.gateway && (path.endsWith("terminal") || path.endsWith("carry")))
      throw Error("网关对话不支持继续");
    if (path.endsWith("terminal")) return { command: s.resume };
    const file = join(agentHome, "exports", `${s.agent}-${s.id}.md`);
    await save(file, markdown(s));
    if (path.endsWith("carry")) {
      if (!agents.some((a) => a.id === b.to)) throw Error("目标 Agent 不可用");
      return {
        command: `${b.to} ${quote("请阅读会话导出文件 " + file + " 后继续")}`,
        path: file,
      };
    }
    return { path: file };
  }
  if (path === "sessions/relocate-claude") return relocate(b, list);
  return {
    sessions: list.map(summary),
    agent,
    agents: agents.map((a) => ({
      agent: a.id,
      name: a.name,
      count: list.filter((s) => s.agent === a.id).length,
    })),
    trash,
    trashDir,
    home: agentHome,
    recording: cfg.recording === true,
    reads: {
      asked: true,
      found: agents.map((a) => ({
        agent: a.id,
        name: a.name,
        on: cfg.reads[a.id] !== false,
        host: cfg.hostReads[a.id] === true,
      })),
    },
  };
}
