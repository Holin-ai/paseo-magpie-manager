import { randomBytes } from "node:crypto";
import type { MaskRule } from "../shared/contracts.ts";
import { RE2JS } from "./parsers.ts";
import type { Row } from "./runtime.ts";
export function validateRules(rules: MaskRule[]) {
  for (const r of rules) {
    if (
      !/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(r.kind) ||
      !!r.prefix === !!r.regex
    )
      throw Error("请填写规则名称及一个匹配条件");
    if (r.regex && RE2JS.compile(r.regex).matcher("").find())
      throw Error("规则不能匹配空文本");
  }
}
type Match = { start: number; end: number; kind: string };
const labels =
  /^(?:password|passwd|pwd|passphrase|secret|(?:access[_-]?|refresh[_-]?|auth[_-]?)token|api[_-]?key|authorization|密码|密钥|令牌)$/i;
const standard: [string, RegExp][] = [
  [
    "PRIVATE_KEY",
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+?-----END [A-Z ]*PRIVATE KEY-----/g,
  ],
  [
    "API_KEY",
    /\b(?:sk-|sk_|rk-|AIza|gh[pousr]_|github_pat_|xox[baprs]-|AKIA)[a-zA-Z0-9._-]{10,}/g,
  ],
  ["TOKEN", /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g],
  ["TOKEN", /\bBearer\s+([a-zA-Z0-9._~+\/-]+=*)/gi],
  [
    "SECRET",
    /(?:[\w-]*(?:password|passwd|pwd|passphrase|secret|token|api[_-]?key)|密码|密钥|令牌)["']?\s*[:=：]\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s"'`,;{}]+))/gi,
  ],
];
const personal: [string, RegExp][] = [
  ["EMAIL", /[\w.%+-]+@[\w.-]+\.[a-zA-Z]{2,}/g],
  [
    "PHONE",
    /(?<!\d)(?:(?:\+?86[- ]?)?1[3-9]\d{9}|(?:\+?1[- .]?)?\(?\d{3}\)?[- .]\d{3}[- .]\d{4}|\+[1-9]\d{7,14})(?!\d)/g,
  ],
];
export class Redactor {
  private readonly salt = randomBytes(8).toString("hex");
  private readonly originals = new Map<string, string>();
  readonly values: { k: string; p: string; n: number }[] = [];
  readonly back: Record<string, number> = {};
  private settings: Row;
  private custom: { kind: string; pattern: ReturnType<typeof RE2JS.compile> }[];
  constructor(settings: Row) {
    this.settings = settings;
    this.custom = (!settings.redact ? [] : (settings.redactRules ?? [])).map(
      (r: MaskRule) => ({
        kind: r.kind,
        pattern: RE2JS.compile(
          r.regex ?? RE2JS.quote(r.prefix!) + "[a-zA-Z0-9._~-]+",
        ),
      }),
    );
  }
  mask(text: string, key = "") {
    const hits: Match[] = [];
    const add = (start: number, end: number, kind: string) => {
      if (end > start) hits.push({ start, end, kind });
      if (hits.length > 10000) throw Error("匹配过多，已停止转发");
    };
    if (this.settings.redact && labels.test(key)) add(0, text.length, "SECRET");
    for (const [kind, pattern] of [
      ...(this.settings.redact ? standard : []),
      ...(this.settings.redactPersonal ? personal : []),
    ])
      for (const m of text.matchAll(pattern)) {
        const value = m.slice(1).find(Boolean) ?? m[0];
        const start = m.index! + m[0].lastIndexOf(value);
        add(start, start + value.length, kind);
      }
    for (const { pattern, kind } of this.custom) {
      const matcher = pattern.matcher(text);
      while (matcher.find()) {
        const index = matcher.groupCount() && matcher.start(1) >= 0 ? 1 : 0;
        add(matcher.start(index), matcher.end(index), kind);
      }
    }
    for (const word of this.settings.redact
      ? (this.settings.redactWords ?? [])
      : [])
      if (word)
        for (
          let i = text.indexOf(word);
          i >= 0;
          i = text.indexOf(word, i + word.length)
        )
          add(i, i + word.length, "WORD");
    hits.sort((a, b) => a.start - b.start || b.end - a.end);
    let cursor = 0,
      output = "";
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      while (i + 1 < hits.length && hits[i + 1].start < h.end)
        h.end = Math.max(h.end, hits[++i].end);
      const original = text.slice(h.start, h.end);
      const p = `{{${h.kind}_${this.salt}_${this.values.length + 1}}}`;
      this.values.push({ k: h.kind, p, n: 1 });
      this.originals.set(p, original);
      output += text.slice(cursor, h.start) + p;
      cursor = h.end;
    }
    return output + text.slice(cursor);
  }
  restore(text: string) {
    return text.replace(/\{\{[\w]+_[0-9a-f]{16}_\d+\}\}/g, (p) => {
      if (!this.originals.has(p)) return p;
      this.back[p] = (this.back[p] || 0) + 1;
      return this.originals.get(p)!;
    });
  }
  // A stream can split one placeholder between multiple JSON events.
  private pending = new Map<string, string>();
  delta(text: string, id: string) {
    let value = (this.pending.get(id) ?? "") + text;
    this.pending.delete(id);
    if (this.values.length) {
      const last = value.lastIndexOf("{{");
      const i =
        last >= 0 &&
        value.length - last < 100 &&
        this.values.some(
          (v) => v.p.startsWith(value.slice(last)) && v.p !== value.slice(last),
        )
          ? last
          : value.endsWith("{")
            ? value.length - 1
            : -1;
      if (i >= 0) {
        this.pending.set(id, value.slice(i));
        value = value.slice(0, i);
      }
    }
    return this.restore(value);
  }
  flush() {
    const parts = [...this.pending];
    this.pending.clear();
    return parts;
  }
}
export function mapStrings(
  value: any,
  fn: (text: string, key: string) => string,
  key = "",
  depth = 0,
): any {
  if (depth > 100) throw Error("JSON 嵌套过深");
  if (typeof value === "string") return fn(value, key);
  if (Array.isArray(value))
    return value.map((v) => mapStrings(v, fn, key, depth + 1));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        mapStrings(v, fn, k, depth + 1),
      ]),
    );
  return value;
}
export function preview(settings: Row, text: string) {
  const off = !settings.redact && !settings.redactPersonal;
  const r = new Redactor(
    off ? { ...settings, redact: true, redactPersonal: true } : settings,
  );
  return {
    off,
    text: r.mask(text),
    hits: r.values.map((v) => ({ kind: v.k })),
  };
}
