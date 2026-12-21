import { copyFile, stat, truncate } from "node:fs/promises";
import { runtime } from "./runtime.ts";
import { join } from "node:path";
import { io } from "./logs.ts";

export const clearUsageLogs = () => io(clear);
async function clear(): Promise<{
  ok: boolean;
  backup: string | null;
  error: string | null;
  message: string;
}> {
  const dir = join(runtime, "data");
  const file = join(dir, "usage.jsonl");
  const info = await stat(file).catch(() => null);
  let backup: string | null = null;
  if (info && info.size > 0) {
    const stamp = new Date()
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(".", "-")
      .replace("T", "-");
    backup = `${file}.bak-${stamp}`;
    try {
      await copyFile(file, backup);
    } catch (error) {
      return {
        ok: false,
        backup: null,
        error: `备份请求日志失败：${String(error)}`,
        message: "",
      };
    }
    try {
      await truncate(file, 0);
    } catch (error) {
      return {
        ok: false,
        backup,
        error: `清空请求日志失败：${String(error)}`,
        message: "",
      };
    }
  }
  const backupNote = backup ? `（备份：${backup}）` : "";
  return {
    ok: true,
    backup,
    error: null,
    message:
      info && info.size > 0
        ? `已删除请求日志并重置用量统计${backupNote}`
        : "没有请求日志，已重置用量统计",
  };
}
