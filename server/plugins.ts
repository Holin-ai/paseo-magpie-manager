/**
 * server/plugins.ts — Magpie 社区插件清点与页面入口。
 * 数据来源三处，全部只读：
 *   1. `magpie plugin ls`（人读表格：开关状态、页面标题、提供者与登录态）
 *   2. `magpie plugin ls --json`（机器读：spec、options.servicePort、provides）
 *   3. `~/.config/magpie/plugin-providers.json`（提供者细节兜底）
 * 页面服务端口只认插件自己的 options.servicePort，绝不猜 magpie web 的口。
 */
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { homedir } from "node:os";
import { runMagpie } from "./magpie-cli.ts";

export type PluginProvider = {
  id: string;
  name: string;
  models: number | null;
  state: string;
  signedIn: boolean;
  loginCommand: string;
};

export type PluginPage = { title: string; port: number | null; url: string | null; up: boolean };

export type PluginInfo = {
  spec: string;
  name: string;
  version: string | null;
  enabled: boolean;
  provides: string[];
  page: PluginPage | null;
  providers: PluginProvider[];
};

export type PluginList = {
  ok: boolean;
  items: PluginInfo[];
  bun: string | null;
  webPluginsUrl: string;
  error: string | null;
  message: string;
};

const configDir = () => process.env.MAGPIE_CONFIG_DIR || join(homedir(), ".config", "magpie");

/** 去掉 ANSI，再把 `magpie plugin ls` 的表格拆成 spec → 开关/页面/提供者。 */
export function parsePluginTable(raw: string): Map<string, { enabled: boolean; pageTitle: string | null; providers: PluginProvider[] }> {
  const table = new Map<string, { enabled: boolean; pageTitle: string | null; providers: PluginProvider[] }>();
  let current: { enabled: boolean; pageTitle: string | null; providers: PluginProvider[] } | null = null;
  for (const line of raw.split("\n")) {
    const clean = line.replace(/\x1b\[[0-9;]*m/g, "").replace(/\r/g, "");
    if (!clean.trim() || /^(magpie:|usage:)/.test(clean.trim())) continue;
    if (!/^\s/.test(clean)) {
      const head = clean.trim().match(/^(.+?)\s{2,}(on|off)$/);
      if (!head) { current = null; continue; }
      current = { enabled: head[2] === "on", pageTitle: null, providers: [] };
      table.set(head[1].trim(), current);
      continue;
    }
    if (!current) continue;
    const trimmed = clean.trim();
    const page = trimmed.match(/^page\s{2,}(.+)$/);
    if (page) {
      current.pageTitle = page[1].replace(/\s*\([^()]*\)\s*$/, "").trim() || page[1].trim();
      continue;
    }
    const provider = trimmed.match(/^(\S+)\s+\((.+?),\s*(\d+)\s+models?\)\s*(.*)$/);
    if (provider) {
      const state = provider[4].trim();
      const signedIn = /signed in/i.test(state) && !/not signed in/i.test(state);
      current.providers.push({
        id: provider[1],
        name: provider[2].trim(),
        models: Number(provider[3]),
        state,
        signedIn,
        loginCommand: `magpie plugin login ${provider[1]}`,
      });
    }
  }
  return table;
}

/** `magpie plugin ls --json` 的输出前面可能混着日志行，取最外层 JSON。 */
export function parsePluginJson(raw: string): {
  plugins: Array<{ spec: string; options?: Record<string, unknown> }>;
  providers: Array<{ id: string; spec: string; name?: string }>;
  loaded: Array<{ spec: string; provides?: string[]; files?: string[] }>;
  bunVersion: string | null;
} | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1));
    return {
      plugins: Array.isArray(parsed?.plugins) ? parsed.plugins : [],
      providers: Array.isArray(parsed?.providers) ? parsed.providers : [],
      loaded: Array.isArray(parsed?.loaded) ? parsed.loaded : [],
      bunVersion: typeof parsed?.bunVersion === "string" ? parsed.bunVersion : null,
    };
  } catch {
    return null;
  }
}

/** 页面服务地址：插件自己声明 servicePort 才给入口，避免又指回 magpie web。 */
export function pageUrlFor(port: number | null | undefined, host = "127.0.0.1"): string | null {
  if (!port || !Number.isFinite(port) || port <= 0 || port > 65535) return null;
  return `http://${host}:${port}/`;
}

async function probe(url: string | null, timeoutMs = 900): Promise<boolean> {
  if (!url) return false;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return res.status < 500;
  } catch {
    return false;
  }
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return null;
  }
}

async function versionOf(spec: string): Promise<string | null> {
  const pkg = await readJson<{ version?: string }>(join(spec, "package.json"));
  return pkg?.version ?? null;
}

export async function listPlugins(): Promise<PluginList> {
  const plain = await runMagpie(["plugin", "ls"]);
  const machine = await runMagpie(["plugin", "ls", "--json"]);
  const table = parsePluginTable(plain.output);
  const meta = parsePluginJson(machine.output);
  const providerFile = await readJson<Array<{ id: string; spec: string; name?: string; models?: unknown[] }>>(
    join(configDir(), "plugin-providers.json"),
  );

  // 网关中间件/hook 是文件型条目，会在 `magpie plugin ls` 里和社区插件同表出现；插件卡片不展示它们。
  const specs = new Set<string>(
    [...table.keys(), ...(meta?.plugins ?? []).map((p) => p.spec)]
      .filter((spec) => !/\.(middleware|hooks)\.[cm]?[jt]s$/i.test(spec)),
  );
  const options = new Map((meta?.plugins ?? []).map((p) => [p.spec, p.options ?? {}]));
  const provides = new Map((meta?.loaded ?? []).map((l) => [l.spec, l.provides ?? []]));

  const items: PluginInfo[] = [];
  for (const spec of specs) {
    const row = table.get(spec);
    const option = options.get(spec) ?? {};
    const port = typeof option.servicePort === "number" ? option.servicePort : null;
    const url = pageUrlFor(port);
    const fromJson = (meta?.providers ?? []).filter((p) => p.spec === spec);
    const providers: PluginProvider[] = row?.providers?.length
      ? row.providers
      : fromJson.map((p) => ({
          id: p.id,
          name: p.name || p.id,
          models: (providerFile ?? []).find((f) => f.id === p.id)?.models?.length ?? null,
          state: "",
          signedIn: false,
          loginCommand: `magpie plugin login ${p.id}`,
        }));
    items.push({
      spec,
      name: row?.pageTitle || providers[0]?.name || basename(spec),
      version: await versionOf(spec),
      enabled: row?.enabled ?? true,
      provides: provides.get(spec) ?? [],
      page: (row?.pageTitle || port)
        ? { title: row?.pageTitle ?? basename(spec), port, url, up: await probe(url) }
        : null,
      providers,
    });
  }

  items.sort((a, b) => a.name.localeCompare(b.name));
  return {
    ok: plain.ok || !!meta,
    items,
    bun: meta?.bunVersion ?? null,
    webPluginsUrl: "http://127.0.0.1:3430/plugins/",
    error: plain.ok ? null : plain.error || machine.error,
    message: items.length ? "" : "没有安装社区插件",
  };
}

export type PluginAction = { action: "list" } | { action: "toggle"; spec: string; on: boolean } | { action: "reload"; spec: string };

export async function managePlugins(input: PluginAction): Promise<PluginList & { message: string }> {
  if (input.action === "toggle" && input.spec) {
    const done = await runMagpie(["plugin", input.on ? "on" : "off", input.spec]);
    const list = await listPlugins();
    return { ...list, ok: done.ok && list.ok, error: done.ok ? list.error : done.error, message: done.output || list.message };
  }
  if (input.action === "reload" && input.spec) {
    const off = await runMagpie(["plugin", "off", input.spec]);
    const on = await runMagpie(["plugin", "on", input.spec]);
    const list = await listPlugins();
    return { ...list, ok: off.ok && on.ok && list.ok, error: off.ok && on.ok ? list.error : off.error || on.error, message: on.output || off.output || list.message };
  }
  return { ...(await listPlugins()), message: "" };
}
