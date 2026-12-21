import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { data, save, load, type Row } from "./runtime.ts";
import { deadline } from "./deadline.ts";
import rtkIcon from "./rtk-icon.ts";
const location = (file: string) => join(data, "icons", file + ".json");
export async function icons(path: string, method: string, b: Row) {
  if (method === "GET") {
    const file = path.slice(6);
    if (file === "builtin-rtk.png") return { uri: rtkIcon, mime: "image/png" };
    if (!/^[a-f0-9-]{36}$/.test(file)) return {};
    return load(location(file), {});
  }
  const url = new URL(b.url);
  if (url.protocol !== "https:" || url.username || url.password)
    throw Error("请使用不含凭据的 HTTPS 图片地址");
  const response = await fetch(
    path === "icons/favicon" ? new URL("/favicon.ico", url) : url,
    { redirect: "error", signal: deadline(5000) },
  );
  const type = response.headers.get("content-type")?.split(";")[0];
  if (
    !response.ok ||
    !type ||
    ![
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/x-icon",
      "image/vnd.microsoft.icon",
      "image/gif",
    ].includes(type)
  ) {
    await response.body?.cancel();
    throw Error("未取得可用的站点图标");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const buf of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += buf.length;
    if (size > 256 * 1024) throw Error("图标超过 256 KiB");
    chunks.push(Buffer.from(buf));
  }
  const file = randomUUID();
  await save(location(file), {
    uri: `data:${type};base64,${Buffer.concat(chunks).toString("base64")}`,
  });
  return { icon: "file:" + file };
}
