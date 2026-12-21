import { isAbsolute, join, resolve, dirname } from "node:path";
import {
  readdir,
  lstat,
  realpath,
  readFile,
  rename,
  mkdir,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { agentHome, data, save, type Row } from "./runtime.ts";
const plans = new Map<string, { signature: string; expires: number }>();
// Only simple, inactive, plugin-owned Claude project directories are migrated.
export async function relocate(b: Row, list: Row[]) {
  const { from, to } = b;
  if (
    ![from, to].every(
      (p) =>
        typeof p === "string" &&
        isAbsolute(p) &&
        resolve(p) === p &&
        p !== "/" &&
        p.length < 180,
    ) ||
    from === to ||
    b.wsl
  )
    throw Error("请选择不同的 Linux 项目绝对路径");
  const root = join(agentHome, ".claude/projects");
  const folder = (cwd: string) => join(root, cwd.replace(/[^a-zA-Z0-9]/g, "-"));
  const src = folder(from),
    dest = folder(to);
  const rows = list.filter((s) => s.agent === "claude" && s.cwd === from);
  if (!rows.length || rows.some((s) => !s.deletable || dirname(s.path) !== src))
    throw Error("没有可迁移的会话，或会话近期仍有活动");
  if ((await realpath(src)) !== src) throw Error("不支持链接项目");
  const files = await readdir(src, { withFileTypes: true });
  if (
    files.length !== rows.length ||
    files.some(
      (f) => !f.isFile() || !rows.some((s) => s.path === join(src, f.name)),
    )
  )
    throw Error("该项目包含附加文件或子代理，暂不支持自动迁移");
  const checkDest = async () => {
    if (
      await lstat(dest).catch((e) => {
        if (e.code === "ENOENT") return null;
        throw e;
      })
    )
      throw Error("目标会话目录已经存在");
  };
  await checkDest();
  const signature = JSON.stringify([
    from,
    to,
    rows.map((s) => [s.id, s.size, s.last]),
  ]);
  const now = Date.now();
  for (const [k, v] of plans) if (v.expires < now) plans.delete(k);
  if (!b.token) {
    const token = randomUUID();
    if (plans.size >= 50) plans.clear();
    plans.set(token, { signature, expires: now + 300000 });
    return {
      token,
      sessions: rows.length,
      bytes: rows.reduce((n, s) => n + s.size, 0),
      from,
      to,
    };
  }
  const plan = plans.get(b.token);
  plans.delete(b.token);
  if (plan?.signature !== signature)
    throw Error("会话已变更或预览已过期，请重新预览");
  const dir = join(data, "backups", randomUUID()),
    backup = join(dir, "original"),
    stage = join(dir, "migrated");
  await mkdir(stage, { recursive: true, mode: 0o700 });
  for (const s of rows) {
    const text = await readFile(s.path, "utf8");
    const converted = text
      .split("\n")
      .map((line) => {
        if (!line.trim()) return line;
        const row = JSON.parse(line);
        if (row.cwd === from) {
          row.cwd = to;
          return JSON.stringify(row);
        }
        return line;
      })
      .join("\n");
    await save(join(stage, s.path.slice(src.length + 1)), converted);
  }
  if ((await readdir(src)).length !== files.length)
    throw Error("目录已发生变化");
  for (const s of rows) {
    const info = await lstat(s.path);
    if (
      !info.isFile() ||
      info.mtime.toISOString() !== s.last ||
      info.size !== s.size
    )
      throw Error("会话正在变化，已取消迁移");
  }
  await checkDest();
  await rename(src, backup);
  try {
    await rename(stage, dest);
  } catch (e) {
    await rename(backup, src);
    throw e;
  }
  return { backup, to };
}
