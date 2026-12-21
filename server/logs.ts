import { join } from "node:path";
import { appendFile, readFile } from "node:fs/promises";
import { data, save, serial, type Row } from "./runtime.ts";
export const io = serial();
const path = (name: string) => join(data, name + ".jsonl");
export async function entries(name: string): Promise<Row[]> {
  const text = await readFile(path(name), "utf8").catch((e) => {
    if (e.code === "ENOENT") return "";
    throw e;
  });
  const result: Row[] = [];
  for (const line of text.split("\n")) {
    try {
      if (line) result.push(JSON.parse(line));
    } catch {}
  }
  return result.reverse();
}
export const append = (name: string, item: Row) =>
  io(async () => {
    const file = path(name);
    await appendFile(file, JSON.stringify(item) + "\n", { mode: 0o600 });
    if (Math.random() < 0.01) {
      const rows = await entries(name);
      if (rows.length > 10000)
        await save(
          file,
          rows
            .slice(0, 10000)
            .reverse()
            .map((r) => JSON.stringify(r))
            .join("\n") + "\n",
        );
    }
  });
export async function masks(path: string, q: URLSearchParams) {
  const rows = await entries("redaction");
  if (path === "masking/records") {
    const before = q.get("before");
    const all = rows.filter(
      (v) => v.n > 0 && (!before || BigInt(v.key) < BigInt(before)),
    );
    return { records: all.slice(0, 20), more: all.length > 20 };
  }
  const recent = rows.filter(
    (v) =>
      Date.parse(v.t) >=
      new Date().setHours(0, 0, 0, 0) -
        86400000 * (Number(q.get("days") || 7) - 1),
  );
  const kinds = new Map<string, number>();
  let n = 0,
    putBack = 0;
  for (const r of recent)
    for (const v of r.values) {
      n += v.n;
      putBack += r.back[v.p] ?? 0;
      kinds.set(v.k, (kinds.get(v.k) ?? 0) + v.n);
    }
  return {
    n,
    requests: recent.filter((r) => r.n > 0).length,
    checked: [
      {
        name: "gateway",
        looked: recent.filter((r) => !r.bypass).length,
        whole: recent.filter((r) => r.bypass).length,
      },
    ],
    putBack,
    notPutBack: Math.max(0, n - putBack),
    kinds: [...kinds].map(([name, n]) => ({ name, n })),
  };
}
function total(list: Row[]) {
  return {
    calls: list.length,
    input: list.reduce((n, r) => n + (r.in || 0), 0),
    output: list.reduce((n, r) => n + (r.out || 0), 0),
    cache_read: list.reduce((n, r) => n + (r.cache_read || 0), 0),
    cache_write: list.reduce((n, r) => n + (r.cache_write || 0), 0),
    errors: list.filter((r) => r.status >= 400).length,
    unpriced: list.length,
  };
}
export async function logs(path: string, q: URLSearchParams) {
  const all = await entries("usage");
  if (path === "gateway/call") {
    const call = all.find(
      (r) => String(r.id) === (q.get("id") || q.get("route")),
    );
    if (!call) throw Error("未找到调用记录");
    return call;
  }
  if (path.startsWith("gateway/")) {
    const rows = all
      .filter((v) => !q.get("day") || v.t.startsWith(q.get("day")))
      .filter((v) => v.seq > Number(q.get("after") ?? 0));
    return {
      routes: rows.slice(0, 80).reverse(),
      seq: all[0]?.seq ?? 0,
      days: [...new Set(all.map((v) => v.t.slice(0, 10)))],
    };
  }
  if (path === "usage/clear") return { ok: true };
  if (path === "usage/quotas") return { rows: [] };
  if (path === "usage/quotas/refresh") throw Error("此供应商未配置额度接口");
  const period = q.get("period") || "today",
    daily = ["7d", "30d", "all"].includes(period);
  const now = new Date();
  const midnight = now.setHours(0, 0, 0, 0);
  const first = all.reduce(
    (min, v) => Math.min(min, Date.parse(v.t) || midnight),
    midnight,
  );
  const span =
    period === "all"
      ? 1 + Math.floor((midnight - first + 86399999) / 86400000)
      : daily
        ? parseInt(period)
        : 1;
  const size = daily ? Math.min(366, span) : 24;
  const step = daily ? 86400000 * Math.ceil(span / size) : 3600000;
  const start = midnight + 86400000 - size * step;
  const rows = all.filter(
    (r) =>
      Date.parse(r.t) >= start &&
      ["agent", "provider", "purpose"].every(
        (k) => !q.get(k) || r[k] === q.get(k),
      ) &&
      (!q.get("failed") || r.status >= 400) &&
      (!q.get("retried") || (r.tries?.length > 1 && r.status < 400)) &&
      (!q.get("via") || q.get("via") === "gateway") &&
      (!q.get("q") || JSON.stringify(r).includes(q.get("q")!)),
  );
  const offset = Number(q.get("offset")),
    limit = Math.min(200, Number(q.get("limit") || 50));
  const group = (key: string) =>
    [...new Set(rows.map((v) => v[key]))].map((id) => ({
      id,
      [key]: id,
      ...total(rows.filter((r) => r[key] === id)),
    }));
  const buckets = Array.from({ length: size }, () => [] as Row[]);
  for (const r of rows)
    buckets[Math.floor((Date.parse(r.t) - start) / step)]?.push(r);
  const series = buckets.map((list, i) => ({
    label: daily
      ? new Date(start + i * step).toISOString().slice(5, 10)
      : `${i}:00`,
    t: new Date(start + i * step).toISOString(),
    ...total(list),
  }));
  const days = new Map<string, Row[]>();
  for (const r of all) {
    const k = r.t?.slice(0, 10);
    if (!k) continue;
    const list = days.get(k) ?? [];
    list.push(r);
    days.set(k, list);
  }
  return {
    ...total(rows),
    rows: rows.slice(offset, offset + limit),
    total: rows.length,
    through: total(rows),
    series,
    purposes: group("purpose"),
    agents: group("agent"),
    models: group("model"),
    providers: group("provider"),
    days: [...days].map(([date, list]) => ({ date, ...total(list) })),
  };
}
