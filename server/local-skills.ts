import { open, readdir, realpath, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { basename, join } from "node:path";
import { homedir } from "node:os";
import type { LocalSkillScan } from "../shared/contracts.ts";

// The plugin keeps managed resources in its own HOME.
// Resolve these user-wide directories in the Paseo server process instead.
const locations = [
  ["Shared", ".agents/skills"], ["Claude Code", ".claude/skills"],
  ["Codex", ".codex/skills"], ["Pi", ".pi/agent/skills"],
  ["Gemini CLI", ".gemini/skills"], ["Gemini CLI · config", ".gemini/config/skills"],
  ["OpenCode", ".config/opencode/skills"], ["OpenCode · home", ".opencode/skills"],
  ["Qwen Code", ".qwen/skills"], ["Cursor", ".cursor/skills"],
  ["Windsurf", ".codeium/windsurf/skills"], ["Goose", ".config/goose/skills"],
  ["OpenClaw", ".openclaw/skills"], ["OpenClaw · workspace", ".openclaw/workspace/skills"],
  ["Hermes", ".hermes/skills"], ["Kimi", ".kimi/skills"], ["Droid", ".factory/skills"],
  ["Amp", ".config/amp/skills"], ["Trae", ".trae/skills"], ["Roo Code", ".roo/skills"],
] as const;
const ignored = new Set(["node_modules", "__pycache__", "venv", "site-packages", "_org"]);
const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT";

// Only use a simple front matter name as a search hint. Magpie TS will read
// the authoritative metadata and check for duplicates when a row is opened.
async function readName(dir: string) {
  const file = await open(join(dir,"SKILL.md"), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile()) return null;
    const buffer = Buffer.alloc(4096);
    const {bytesRead} = await file.read(buffer,0,buffer.length,0);
    const header = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m;
    const text = buffer.toString("utf8",0,bytesRead);
    const meta = /^\uFEFF?---[ \t]*\r?\n/.test(text) ? header.exec(text)?.[1] : "";
    const name = /^name:[ \t]*([^\r\n]{1,160})$/m.exec(meta ?? "")?.[1]?.trim().replace(/^(['"])(.*)\1$/, "$2");
    return name && !/^[|>#]/.test(name) ? name : basename(dir);
  } finally {
    await file.close();
  }
}

export async function scanLocalSkills(home = homedir()): Promise<LocalSkillScan> {
  const result: LocalSkillScan = {roots:[],items:[],skipped:0,truncated:false};
  const byDir = new Map<string,LocalSkillScan["items"][number]>();
  const queue: {dir:string; root:number; depth:number}[] = [];
  const limit = 10000;
  async function enqueue(dir:string, root:number, depth:number) {
    const children = await readdir(dir,{withFileTypes:true});
    for (const child of children) {
      if (child.name.startsWith(".") || ignored.has(child.name) || !(child.isDirectory() || child.isSymbolicLink())) continue;
      if (queue.length >= limit) { result.truncated = true; break; }
      queue.push({dir:join(dir,child.name),root,depth});
    }
  }
  const roots: (readonly [string,string])[] = [...locations];
  // Named Claude and Pi profiles can have a separate skills folder.
  for (const [agent,parent] of [["Pi",".pi"],["Claude Code",".claude"]]) {
    try {
      const profiles = await readdir(join(home,parent),{withFileTypes:true});
      for (const profile of profiles) {
        if (!profile.isDirectory() || profile.name.startsWith(".") || ignored.has(profile.name) || profile.name==="skills") continue;
        const path = join(parent,profile.name,"skills");
        if (!roots.some(([,dir])=>dir===path)) roots.push([agent+" · "+profile.name,path]);
      }
    } catch (e) { if (!missing(e)) result.skipped++; }
  }
  for (const [label,path] of roots) {
    const dir = join(home,path);
    try {
      await enqueue(dir,result.roots.length,label==="Hermes" ? 8 : 1);
      result.roots.push({label,path:"~/"+path});
    } catch (e) {
      if (!missing(e)) result.skipped++;
    }
  }
  const visited = new Set<string>();
  async function inspect({dir,root,depth}:typeof queue[number]) {
    try {
      const actual = await realpath(dir);
      const key = root+"\0"+actual;
      if (visited.has(key)) return;
      visited.add(key);
      const name = await readName(actual).catch(e=>{ if(!missing(e)) throw e; return null; });
      if (!name) {
        if (depth>1 && (await stat(actual)).isDirectory()) await enqueue(actual,root,depth-1);
        return;
      }
      const existing = byDir.get(actual);
      if (existing) {
        if (root < Math.min(...existing.roots)) existing.path = dir;
        existing.roots.push(root);
      } else byDir.set(actual,{name,path:dir,roots:[root]});
    } catch { result.skipped++; }
  }
  for(let start=0;start<queue.length;) {
    // A batch may append more category folders. Advance by its actual size.
    const batch = queue.slice(start,start+24);
    await Promise.all(batch.map(inspect));
    start += batch.length;
  }
  result.items = [...byDir.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.path.localeCompare(b.path));
  for (const item of result.items) item.roots.sort((a,b)=>a-b);
  return result;
}
