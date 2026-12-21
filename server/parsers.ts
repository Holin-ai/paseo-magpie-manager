import { parse as yaml } from "yaml";
import { parse as toml } from "smol-toml";
import { parse as jsonc, type ParseError } from "jsonc-parser";
export function parseConfig(name: string, text: string) {
  if (name.endsWith(".toml")) return toml(text);
  if (name.endsWith(".yaml")) return yaml(text, { maxAliasCount: 50 });
  const errors: ParseError[] = [];
  const value = jsonc(text, errors, { allowTrailingComma: true });
  if (errors.length) throw Error("配置文件解析失败");
  return value;
}
export { RE2JS } from "re2js";
