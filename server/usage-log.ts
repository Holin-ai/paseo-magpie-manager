import { copyFile, stat, truncate } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { officialRequest } from "./official-api.ts";

export async function clearUsageLogs(): Promise<{ ok: boolean; backup: string | null; error: string | null; message: string }> {
  const dir = process.env.MAGPIE_CONFIG_DIR || join(homedir(), ".config", "magpie");
  const file = join(dir, "usage.jsonl");
  const info = await stat(file).catch(() => null);
  let backup: string | null = null;
  if (info && info.size > 0) {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");
    backup = `${file}.bak-${stamp}`;
    try {
      await copyFile(file, backup);
    } catch (error) {
      return { ok: false, backup: null, error: `备份请求日志失败：${String(error)}`, message: "" };
    }
    try {
      // Magpie keeps usage.jsonl open for append; truncating in place keeps that fd valid.
      await truncate(file, 0);
    } catch (error) {
      return { ok: false, backup, error: `清空请求日志失败：${String(error)}`, message: "" };
    }
  }
  let clearError: string | null = null;
  try {
    await officialRequest("usage/clear", "POST", {});
  } catch (error) {
    clearError = String(error);
  }
  const backupNote = backup ? `（备份：${backup}）` : "";
  if (clearError) {
    return { ok: true, backup, error: null, message: `请求日志已删除${backupNote}；用量统计重置失败：${clearError}` };
  }
  return {
    ok: true,
    backup,
    error: null,
    message: info && info.size > 0 ? `已删除请求日志并重置用量统计${backupNote}` : "没有请求日志，已重置用量统计",
  };
}
