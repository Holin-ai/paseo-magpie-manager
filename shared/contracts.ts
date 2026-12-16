/**
 * shared/contracts.ts — RPC contracts for paseo-magpie-manager.
 * Server side spawns the local `magpie` CLI; client side renders the panel.
 */
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const updateStatus = z.object({
  phase: z.enum(["idle", "checking", "available", "current", "installing", "updated", "failed"]),
  version: z.string(),
  target: z.string(),
  message: z.string(),
});

export type UpdateStatus = z.infer<typeof updateStatus>;

const compatItem = z.object({
  id: z.string(),
  title: z.string(),
  state: z.enum(["ok", "degraded", "broken"]),
  detail: z.string(),
  fixable: z.boolean(),
  counted: z.boolean(),
  repaired: z.boolean().optional(),
});
const compatRepair = z.object({ id: z.string(), ok: z.boolean(), action: z.string(), detail: z.string() });

export const magpieCompat = defineRpc({
  name: "magpie.compat",
  input: z.object({
    action: z.enum(["status", "check", "repair"]),
    ids: z.array(z.string()).optional(),
  }),
  output: z.object({
    at: z.string(),
    version: z.string(),
    items: z.array(compatItem),
    ok: z.number(),
    total: z.number(),
    score: z.number(),
    upgraded: z.object({ from: z.string(), to: z.string(), repaired: z.number() }).nullable(),
    repairs: z.array(compatRepair),
  }),
});
export type CompatReport = z.infer<typeof magpieCompat.output>;
export const magpieUpdate = defineRpc({
  name: "magpie.update",
  input: z.discriminatedUnion("action", [
    z.object({ action: z.literal("status") }),
    z.object({ action: z.literal("check") }),
    z.object({ action: z.literal("install"), target: z.string().min(1) }),
  ]),
  output: updateStatus,
});

export const contextTools = defineRpc({
  name: "magpie.library.context-tools",
  input: z.object({ tool: z.enum(["billion-context", "context-mode"]) }).and(z.discriminatedUnion("action", [
    z.object({ action: z.literal("status") }),
    z.object({ action: z.literal("install") }),
    z.object({ action: z.literal("toggle"), agent: z.enum(["claude", "codex", "pi"]), on: z.boolean() }),
  ])),
  output: z.object({
    version: z.string().optional(),
    agents: z.array(z.object({ agent: z.string(), on: z.boolean().nullable(), blocked: z.string().optional() })),
    message: z.string().optional(),
  }),
});

export type ContextToolRequest = z.infer<typeof contextTools.input>;
export type ContextToolStatus = z.infer<typeof contextTools.output>;

const preferences = z.object({
  theme: z.enum(["system", "light", "dark"]).default("system"),
  language: z.enum(["zh", "en"]).default("zh"),
  models: z.array(z.string()).default([]),
  skills: z.array(z.string()).default([]),
  recent: z.array(z.string()).default([]),
});
export type Preferences = z.infer<typeof preferences>;
export const panelPreferences = defineRpc({
  name: "magpie.panel.preferences",
  input: z.object({ theme: z.enum(["system", "light", "dark"]).optional(),
    language: z.enum(["zh", "en"]).optional(),
    list: z.enum(["skills", "models", "recent"]).optional(), value: z.string().min(1).optional(), add: z.boolean().optional() }),
  output: preferences,
});

export const officialApi = defineRpc({
  name: "magpie.official",
  input: z.object({ path: z.string(), method: z.enum(["GET", "POST"]).default("GET"), body: z.unknown().optional() }),
  output: z.object({ ok: z.boolean(), data: z.unknown().optional(), error: z.string().nullable() }),
});
export const usageLogs = defineRpc({
  name: "magpie.usage.logs",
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
  name: "magpie.trash",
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

export const ProviderSchema = z.object({
  id: z.string(),
  name: z.string(),
  host: z.string().nullable(),
  models: z.number().nullable(),
  usedBy: z.array(z.string()).default([]),
});

export const listProviders = defineRpc({
  name: "magpie.list",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    providers: z.array(ProviderSchema),
    raw: z.string().nullable(),
    error: z.string().nullable(),
  }),
});

export const addProvider = defineRpc({
  name: "magpie.add",
  input: z.object({
    name: z.string(),
    key: z.string(),
    baseUrl: z.string().optional(),
  }),
  output: z.object({ ok: z.boolean(), output: z.string(), error: z.string().nullable() }),
});

export const removeProvider = defineRpc({
  name: "magpie.rm",
  input: z.object({ id: z.string() }),
  output: z.object({ ok: z.boolean(), output: z.string(), error: z.string().nullable() }),
});

export const testProvider = defineRpc({
  name: "magpie.test",
  input: z.object({ id: z.string() }),
  output: z.object({ ok: z.boolean(), output: z.string(), error: z.string().nullable() }),
});

export const setProviderKey = defineRpc({
  name: "magpie.setkey",
  input: z.object({ id: z.string(), key: z.string() }),
  output: z.object({ ok: z.boolean(), output: z.string(), error: z.string().nullable() }),
});

export const quotas = defineRpc({
  name: "magpie.quotas",
  input: z.object({}),
  output: z.object({ ok: z.boolean(), body: z.string(), error: z.string().nullable() }),
});

export const presets = defineRpc({
  name: "magpie.presets",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    presets: z.array(z.object({
      label: z.string(),
      id: z.string(),
      group: z.string(),
    })),
    error: z.string().nullable(),
  }),
});

export const webUiUrl = defineRpc({
  name: "magpie.webui",
  input: z.object({}),
  output: z.object({ url: z.string(), up: z.boolean() }),
});

const pluginProvider = z.object({
  id: z.string(),
  name: z.string(),
  models: z.number().nullable(),
  state: z.string(),
  signedIn: z.boolean(),
  loginCommand: z.string(),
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
  provides: z.array(z.string()),
  page: pluginPage.nullable(),
  providers: z.array(pluginProvider),
});

export type PluginItem = z.infer<typeof pluginItem>;

export const magpiePlugins = defineRpc({
  name: "magpie.plugins",
  input: z.discriminatedUnion("action", [
    z.object({ action: z.literal("list") }),
    z.object({ action: z.literal("toggle"), spec: z.string().min(1), on: z.boolean() }),
    z.object({ action: z.literal("reload"), spec: z.string().min(1) }),
  ]),
  output: z.object({
    ok: z.boolean(),
    items: z.array(pluginItem),
    bun: z.string().nullable(),
    webPluginsUrl: z.string(),
    error: z.string().nullable(),
    message: z.string(),
  }),
});
export type PluginReport = z.infer<typeof magpiePlugins.output>;

export const quotaJson = defineRpc({
  name: "magpie.quota.json",
  input: z.object({}),
  output: z.object({ ok: z.boolean(), body: z.string(), error: z.string().nullable() }),
});

export const listAgents = defineRpc({
  name: "magpie.agents",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    agents: z.array(z.object({
      name: z.string(),
      detail: z.string(),
      detected: z.boolean(),
    })),
    error: z.string().nullable(),
  }),
});

export const setAgentModel = defineRpc({
  name: "magpie.agent.setmodel",
  input: z.object({ agent: z.string(), model: z.string() }),
  output: z.object({ ok: z.boolean(), output: z.string(), error: z.string().nullable() }),
});

export const listGroups = defineRpc({
  name: "magpie.groups",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    groups: z.array(z.object({ id: z.string(), raw: z.string() })),
    error: z.string().nullable(),
  }),
});

export const addGroup = defineRpc({
  name: "magpie.group.add",
  input: z.object({ name: z.string(), models: z.string(), routing: z.string().optional() }),
  output: z.object({ ok: z.boolean(), output: z.string(), error: z.string().nullable() }),
});

export const removeGroup = defineRpc({
  name: "magpie.group.rm",
  input: z.object({ id: z.string() }),
  output: z.object({ ok: z.boolean(), output: z.string(), error: z.string().nullable() }),
});

export const listModels = defineRpc({
  name: "magpie.models",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    models: z.array(z.string()),
    error: z.string().nullable(),
  }),
});
