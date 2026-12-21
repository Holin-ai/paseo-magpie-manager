import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const preferences = z.object({
  hostAgents: z.boolean().optional(),
  gatewayAddress: z.string().optional(),
  theme: z.enum(["system", "light", "dark"]).default("system"),
  language: z.enum(["zh", "en"]).default("zh"),
  models: z.array(z.string()).default([]),
  skills: z.array(z.string()).default([]),
  recent: z.array(z.string()).default([]),
});
export type Preferences = z.infer<typeof preferences>;
export const panelPreferences = defineRpc({
  name: "magpie-ts.panel.preferences",
  input: z.object({ theme: z.enum(["system", "light", "dark"]).optional(),
    language: z.enum(["zh", "en"]).optional(),
    list: z.enum(["skills", "models", "recent"]).optional(), value: z.string().min(1).optional(), add: z.boolean().optional() }),
  output: preferences,
});

export const reconcilePiCatalog = defineRpc({
  name: "magpie-ts.pi.reconcile",
  input: z.object({}).strict(),
  output: z.object({ ok: z.boolean() }),
});

export const officialApi = defineRpc({
  name: "magpie-ts.official",
  input: z.object({ path: z.string(), method: z.enum(["GET", "POST"]).default("GET"), body: z.unknown().optional() }),
  output: z.object({ ok: z.boolean(), data: z.unknown().optional(), error: z.string().nullable() }),
});
export const usageLogs = defineRpc({
  name: "magpie-ts.usage.logs",
  input: z.object({ action: z.literal("clear") }),
  output: z.object({ ok: z.boolean(), backup: z.string().nullable(), error: z.string().nullable(), message: z.string() }),
});
const trashItem = z.object({
  key: z.string(),
  agent: z.string().optional(),
  id: z.string().optional(),
  title: z.string().optional(),
  cwd: z.string().optional(),
  deleted: z.string().optional(),
  name: z.string().optional(),
  gateway: z.boolean().optional(),
  size: z.number().optional(),
});
export type TrashItem = z.infer<typeof trashItem>;
export const magpieTrash = defineRpc({
  name: "magpie-ts.trash",
  input: z.discriminatedUnion("action", [
    z.object({ action: z.literal("list") }),
    z.object({ action: z.literal("restore"), key: z.string().min(1) }),
    z.object({ action: z.literal("purge"), keys: z.array(z.string().min(1)).min(1) }),
    z.object({ action: z.literal("empty") }),
  ]),
  output: z.object({
    ok: z.boolean(),
    items: z.array(trashItem),
    trashDir: z.string().nullable(),
    error: z.string().nullable(),
    message: z.string(),
  }),
});
export type TrashReport = z.infer<typeof magpieTrash.output>;

const pluginProvider = z.object({
  id: z.string(),
  name: z.string(),
  models: z.number().nullable(),
  signedIn: z.boolean(),
});

const pluginPage = z.object({
  title: z.string(),
  port: z.number().nullable(),
  url: z.string().nullable(),
  up: z.boolean(),
});

const pluginItem = z.object({
  spec: z.string(),
  name: z.string(),
  version: z.string().nullable(),
  enabled: z.boolean(),
  loadError: z.string().optional(),
  provides: z.array(z.string()),
  page: pluginPage.nullable(),
  providers: z.array(pluginProvider),
});

export type PluginItem = z.infer<typeof pluginItem>;

export const magpiePlugins = defineRpc({
  name: "magpie-ts.plugins",
  input: z.discriminatedUnion("action", [
    z.object({ action: z.literal("list") }),
    z.object({ action: z.literal("toggle"), spec: z.string().min(1), on: z.boolean() }),
    z.object({ action: z.literal("add"), spec: z.string().trim().min(1) }),
    z.object({ action: z.literal("remove"), spec: z.string().min(1) }),
    z.object({ action: z.literal("reload"), spec: z.string().min(1) }),
  ]),
  output: z.object({
    ok: z.boolean(),
    items: z.array(pluginItem),
    bun: z.string().nullable(),
    error: z.string().nullable(),
    message: z.string(),
  }),
});
export type PluginReport = z.infer<typeof magpiePlugins.output>;

// Only send masking metadata to Paseo. The engine also knows the original
// values, request excerpts and the full settings, none of which belong here.
const maskRule = z.object({
  kind: z.string().max(24),
  prefix: z.string().max(64).optional(),
  regex: z.string().max(300).optional(),
});
const maskRules = z.array(maskRule).max(32);
const maskKey = z.string().regex(/^[1-9][0-9]{0,18}$/);
const maskSummary = z.object({
  requests: z.number(), n: z.number(), putBack: z.number(), notPutBack: z.number(),
  blocked: z.number().optional(), warned: z.number().optional(), unread: z.number().optional(),
  kinds: z.array(z.object({name:z.string(), n:z.number()})).nullish(),
  checked: z.array(z.object({name:z.string(), looked:z.number(), whole:z.number().optional()})).nullish(),
});
const maskRecord = z.object({
  key: maskKey, t:z.string(), what:z.string(), agent:z.string().optional(),
  provider:z.string().optional(), model:z.string().optional(), n:z.number(),
  blocked:z.boolean().optional(), held:z.boolean().optional(),
  back:z.record(z.string(),z.number()).optional(),
  values:z.array(z.object({
    k:z.string(), p:z.string(), n:z.number(), a:z.string().optional(), img:z.boolean().optional(),
  })).optional(),
});
export const masking = defineRpc({
  name: "magpie-ts.masking",
  input: z.discriminatedUnion("action", [
    z.object({action:z.literal("read"), days:z.union([z.literal(1),z.literal(7),z.literal(30)]), before:maskKey.optional()}),
    z.object({action:z.literal("set"), field:z.enum(["redact","redactPersonal"]), on:z.boolean()}),
    z.object({action:z.literal("rules"), previous:maskRules, rules:maskRules}),
    z.object({action:z.literal("preview"), text:z.string().min(1).max(2000)}),
  ]),
  output: z.object({
    settings:z.object({
      redact:z.boolean(), redactPersonal:z.boolean(), rules:maskRules,
      bypass:z.array(z.string()), exceptions:z.boolean(), words:z.boolean(), inactive:z.boolean(),
    }).optional(),
    summary:maskSummary.optional(), records:z.array(maskRecord).optional(), more:z.boolean().optional(),
    preview:z.object({text:z.string(),off:z.boolean(),hits:z.array(z.object({kind:z.string(),action:z.string().optional()}))}).optional(),
  }),
});
export type MaskRequest = z.infer<typeof masking.input>;
export type MaskResult = z.infer<typeof masking.output>;
export type MaskRule = z.infer<typeof maskRule>;

export const localSkills = defineRpc({
  name: "magpie-ts.local-skills",
  input: z.object({}).strict(),
  output: z.object({
    roots: z.array(z.object({ label: z.string(), path: z.string() })),
    items: z.array(z.object({
      name: z.string(), path: z.string(), roots: z.array(z.number().int().nonnegative()),
    })),
    skipped: z.number(), truncated: z.boolean(),
  }),
});
export type LocalSkillScan = z.infer<typeof localSkills.output>;

// No configuration bodies, command lines, endpoints or credentials cross RPC.
export const localResources = defineRpc({
  name: "magpie-ts.local-resources",
  input: z.object({}).strict(),
  output: z.object({
    skipped: z.number().int().nonnegative(),
    items: z.array(z.object({
      kind: z.enum(["servers","hooks","subagents","instructions"]),
      agent: z.string(), name: z.string(), file: z.string(),
      transport: z.enum(["stdio","HTTP","SSE"]).optional(),
      disabled: z.boolean().optional(), count: z.number().int().positive().optional(),
    })),
  }),
});
export type LocalResources = z.infer<typeof localResources.output>;
