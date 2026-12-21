import { basename, isAbsolute } from "node:path";
import { readFile } from "node:fs/promises";
import { pathFor, load, save, type Row } from "./runtime.ts";
// Local, declarative plugin pages never execute third-party scripts in Paseo.
export async function extensions(path: string, b: Row) {
  const file = pathFor("extensions");
  const rows = await load<Row[]>(file, []);
  const i = rows.findIndex((p) => p.spec === b.spec);
  async function read() {
    if (!isAbsolute(b.spec) || !b.spec.endsWith(".json"))
      throw Error("请选择主机上可信的 JSON 扩展描述文件");
    const raw = JSON.parse(await readFile(b.spec, "utf8"));
    const port = raw.servicePort;
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw Error("扩展缺少有效的 servicePort");
    return {
      spec: b.spec,
      ownName: String(raw.name || basename(b.spec)),
      version: String(raw.version || ""),
      options: { servicePort: port },
      page: { title: String(raw.name || basename(b.spec)) },
    };
  }
  if (path === "plugins/add") {
    if (i >= 0) throw Error("扩展已存在");
    rows.push(await read());
  } else if (path !== "plugins") {
    if (i < 0) throw Error("扩展不存在");
    if (path === "plugins/remove") rows.splice(i, 1);
    else rows[i] = b.off ? { ...rows[i], off: true } : await read();
  }
  if (path !== "plugins") await save(file, rows);
  return { plugins: rows };
}
