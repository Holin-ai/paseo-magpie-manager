import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { mkdir, readFile, writeFile, rename, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
export const root = join(homedir(), ".local/share/paseo-magpie-manager");
export const runtime = root,
  agentHome = join(root, "home"),
  data = join(root, "data");
export const version = "0.5.0";
export const gatewayAddress = () => "127.0.0.1:8888";
export const hostAgents = false;
export function runtimeEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { HOME: agentHome, NO_COLOR: "1" };
  for (const key of [
    "PATH",
    "LANG",
    "LC_ALL",
    "TZ",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
  ])
    if (process.env[key]) env[key] = process.env[key];
  return env;
}
export type Row = Record<string, any>;
export function label(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 160 ||
    /[\x00-\x1f/\\]/.test(value) ||
    [".", "..", "constructor", "prototype", "__proto__"].includes(value.trim())
  )
    throw Error("名称无效");
  return value.trim();
}
export async function load<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (e: any) {
    if (e.code === "ENOENT") return fallback;
    throw e;
  }
}
export async function save(file: string, value: unknown) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + "." + randomUUID();
  try {
    await writeFile(
      temp,
      typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n",
      { mode: 0o600, flag: "wx" },
    );
    await rename(temp, file);
  } finally {
    await unlink(temp).catch(() => {});
  }
}
export const pathFor = (file: string) => join(data, file + ".json");
export function serial() {
  let pending = Promise.resolve();
  return <T>(work: () => Promise<T>) => {
    const result = pending.then(work);
    pending = result.then(
      () => {},
      () => {},
    );
    return result;
  };
}
export async function init() {
  await Promise.all(
    [data, agentHome].map((p) => mkdir(p, { recursive: true, mode: 0o700 })),
  );
  const settings = await load<Row | null>(pathFor("settings"), null);
  if (!settings)
    await save(pathFor("settings"), {
      port: 8888,
      redact: false,
      redactPersonal: false,
    });
}
