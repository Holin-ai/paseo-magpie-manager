import { officialRequest } from "./official-api.ts";

export const TRASH_RETENTION_MS = 3 * 24 * 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 30 * 60 * 1000;

type TrashItem = {
  key: string;
  agent?: string;
  id?: string;
  title?: string;
  cwd?: string;
  deleted?: string;
  name?: string;
  gateway?: boolean;
  size?: number;
};
type TrashRequest =
  | { action: "list" }
  | { action: "restore"; key: string }
  | { action: "purge"; keys: string[] }
  | { action: "empty" };

function parseItems(raw: unknown): TrashItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is TrashItem => !!item && typeof item === "object" && typeof (item as TrashItem).key === "string");
}

export function expiredKeys(items: TrashItem[], now = Date.now()): string[] {
  const keys: string[] = [];
  for (const item of items) {
    if (typeof item.deleted !== "string") continue;
    const deletedAt = Date.parse(item.deleted);
    if (Number.isFinite(deletedAt) && now - deletedAt > TRASH_RETENTION_MS) keys.push(item.key);
  }
  return keys;
}

async function readTrash(): Promise<{ items: TrashItem[]; trashDir: string | null }> {
  const data = await officialRequest("sessions/manage", "GET") as { trash?: unknown; trashDir?: unknown };
  return {
    items: parseItems(data?.trash),
    trashDir: typeof data?.trashDir === "string" ? data.trashDir : null,
  };
}

export async function sweepTrash(now = Date.now()): Promise<{ purged: string[]; error: string | null }> {
  try {
    const { items } = await readTrash();
    const keys = expiredKeys(items, now);
    if (!keys.length) return { purged: [], error: null };
    const result = await officialRequest("sessions/purge", "POST", { keys }) as { purged?: unknown };
    const purged = Array.isArray(result?.purged)
      ? result.purged.filter((key): key is string => typeof key === "string")
      : keys;
    return { purged, error: null };
  } catch (error) {
    return { purged: [], error: String(error) };
  }
}

export async function manageTrash(input: TrashRequest) {
  let autoPurged = 0;
  let sweepError: string | null = null;
  try {
    if (input.action === "list") {
      const swept = await sweepTrash();
      autoPurged = swept.purged.length;
      sweepError = swept.error;
    } else if (input.action === "restore") {
      await officialRequest("sessions/restore", "POST", { key: input.key });
    } else if (input.action === "purge") {
      await officialRequest("sessions/purge", "POST", { keys: input.keys });
    } else {
      await officialRequest("sessions/purge", "POST", { all: true });
    }
    const { items, trashDir } = await readTrash();
    const message = autoPurged
      ? `已自动永久删除 ${autoPurged} 个超过 3 天的回收站条目`
      : "";
    return { ok: true, items, trashDir, error: sweepError, message: sweepError ? `自动清理失败：${sweepError}` : message };
  } catch (error) {
    const { items, trashDir } = await readTrash().catch(() => ({ items: [], trashDir: null }));
    return { ok: false, items, trashDir, error: String(error), message: "" };
  }
}

export function startTrashSweeper() {
  const run = () => { void sweepTrash(); };
  const initial = setTimeout(run, 5_000);
  const periodic = setInterval(run, SWEEP_INTERVAL_MS);
  initial.unref?.();
  periodic.unref?.();
  return () => {
    clearTimeout(initial);
    clearInterval(periodic);
  };
}
