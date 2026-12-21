import { constants, access } from "node:fs/promises";
import { join, delimiter } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  agentHome,
  load,
  save,
  pathFor,
  gatewayAddress,
  label,
  type Row,
} from "./runtime.ts";
export const definitions: Record<string, [string, string, string, string?]> = {
  claude: ["Claude Code", ".claude", "CLAUDE.md", ".claude.json"],
  pi: ["Pi", ".pi/agent", "AGENTS.md", ".pi/agent/mcp.json"],
  codex: ["Codex", ".codex", "AGENTS.md"],
  opencode: [
    "OpenCode",
    ".config/opencode",
    "AGENTS.md",
    ".config/opencode/opencode.json",
  ],
  gemini: ["Gemini CLI", ".gemini", "GEMINI.md", ".gemini/settings.json"],
  qwen: ["Qwen Code", ".qwen", "QWEN.md", ".qwen/settings.json"],
};
export const preferences = () =>
  load<Record<string, Row>>(pathFor("agents"), {});
export async function locate(id: string) {
  for (const dir of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    const path = join(dir, id);
    try {
      await access(path, constants.X_OK);
      return path;
    } catch {}
  }
  return "";
}
export async function installed() {
  return (
    await Promise.all(
      Object.entries(definitions).map(async ([id, [name, dir, , mcp]]) => ({
        id,
        name,
        icon: id === "claude" ? "claudecode-color" : id,
        path: await locate(id),
        skills: join(agentHome, dir, "skills"),
        mcp,
      })),
    )
  ).filter((a) => a.path);
}
const url = "http://" + gatewayAddress();
export function environment(id: string, p: Row): Record<string, string> {
  const model = p.model ?? "";
  const dir = join(agentHome, definitions[id][1]);
  switch (id) {
    case "claude":
      return {
        CLAUDE_CONFIG_DIR: dir,
        ANTHROPIC_BASE_URL: url,
        ANTHROPIC_AUTH_TOKEN: "magpie-ts-claude",
        ANTHROPIC_API_KEY: "",
        ANTHROPIC_MODEL: model,
      };
    case "pi":
      return { PI_CODING_AGENT_DIR: dir };
    case "codex":
      return {
        CODEX_HOME: dir,
        OPENAI_API_KEY: "magpie-ts-codex",
        OPENAI_BASE_URL: url + "/v1",
      };
    case "gemini":
      return {
        GEMINI_CLI_HOME: agentHome,
        GOOGLE_GEMINI_BASE_URL: url,
        GEMINI_BASE_URL: url,
        GEMINI_DEFAULT_AUTH_TYPE: "gemini-api-key",
        GEMINI_API_KEY: "magpie-ts-gemini",
        GEMINI_MODEL: model,
      };
    case "qwen":
      return {
        HOME: agentHome,
        QWEN_DEFAULT_AUTH_TYPE: "openai",
        QWEN_CODE_MODEL: model,
        OPENAI_BASE_URL: url + "/v1",
        OPENAI_API_KEY: "magpie-ts-qwen",
        OPENAI_MODEL: model,
      };
    case "opencode":
      return {
        HOME: agentHome,
        XDG_CONFIG_HOME: join(agentHome, ".config"),
        XDG_DATA_HOME: join(agentHome, ".local/share"),
        OPENCODE_CONFIG: join(dir, "opencode.json"),
      };
    default:
      throw Error("未支持的 Agent");
  }
}
export async function syncAgent(id: string, p: Row, models: Row[]) {
  const dir = join(agentHome, definitions[id][1]);
  const model = p.model ?? "";
  if (id === "claude") {
    const path = join(dir, "settings.json");
    const config = await load<Row>(path, {});
    const env = (config.env ??= {});
    for (const [k, v] of Object.entries(environment(id, p)))
      if (k !== "CLAUDE_CONFIG_DIR") {
        if (p.wired && v) env[k] = v;
        else delete env[k];
      }
    if (p.wired && p.effort) config.effortLevel = p.effort;
    else delete config.effortLevel;
    if (p.wired && model) {
      config.model = model;
      config.modelPicker = {
        options: models.map((m) => ({
          model: m.id,
          label: m.routeGroup ? `${m.name || m.id} · 路由组` : (m.name || m.id),
          description: "via magpie-ts",
        })),
      };
    } else {
      delete config.model;
      delete config.modelPicker;
    }
    await save(path, config);
  } else if (id === "pi") {
    const path = join(dir, "settings.json"),
      mf = join(dir, "models.json");
    const config = await load<Row>(path, {}),
      m = await load<Row>(mf, {});
    const previousSettings = { ...config };
    const previousProvider = m.providers?.["magpie-ts"];
    m.providers ??= {};
    if (p.wired) {
      config.defaultProvider = "magpie-ts";
      config.defaultModel = model;
      if (p.effort) config.defaultThinkingLevel = p.effort;
      else delete config.defaultThinkingLevel;
      m.providers["magpie-ts"] = {
        baseUrl: url + "/v1",
        apiKey: "magpie-ts-pi",
        api: "anthropic-messages",
        models: models.map((v) => ({
          id: v.id,
          name: v.name,
          api:
            v.api === "chat"
              ? "openai-completions"
              : v.api === "responses"
                ? "openai-responses"
                : "anthropic-messages",
          reasoning: true,
          input: ["text"],
          contextWindow: v.context || 200000,
          maxTokens: v.output || 8192,
        })),
      };
    } else {
      delete m.providers["magpie-ts"];
      delete config.defaultProvider;
      delete config.defaultModel;
      delete config.defaultThinkingLevel;
    }
    if (!isDeepStrictEqual(previousProvider, m.providers["magpie-ts"])) await save(mf, m);
    if (!isDeepStrictEqual(previousSettings, config)) await save(path, config);
  } else if (id === "gemini") {
    const path = join(dir, "settings.json");
    const config = await load<Row>(path, {});
    const auth = ((config.security ??= {}).auth ??= {});
    if (p.wired) {
      auth.selectedType = "gemini-api-key";
      (config.model ??= {}).name = model;
    } else {
      delete auth.selectedType;
      if (config.model) delete config.model.name;
    }
    await save(path, config);
  } else if (id === "opencode") {
    const file = join(dir, "opencode.json");
    const config = await load<Row>(file, {});
    config.provider ??= {};
    if (p.wired) {
      config.model = "magpie-ts/" + model;
      config.provider["magpie-ts"] = {
        npm: "@ai-sdk/openai-compatible",
        name: "Magpie TS",
        options: { baseURL: url + "/v1", apiKey: "magpie-ts-opencode" },
        models: Object.fromEntries(models.map((m) => [m.id, { name: m.name }])),
      };
    } else {
      delete config.provider["magpie-ts"];
      delete config.model;
    }
    await save(file, config);
  } else if (id === "codex") {
    await save(
      join(dir, "config.toml"),
      p.wired
        ? `model = ${JSON.stringify(model)}\nmodel_provider = "magpie_ts"\n[model_providers.magpie_ts]\nname = "Magpie TS"\nbase_url = "${url}/v1"\nenv_key = "OPENAI_API_KEY"\nwire_api = "responses"\n`
        : "",
    );
  }
}
export async function agentApi(
  path: string,
  b: Row,
  models: Row[],
  snapshot: () => Promise<Row>,
  apply: (v: Row) => Promise<unknown>,
) {
  const prefs = await preferences();
  const profiles = await load<Record<string, Row>>(pathFor("profiles"), {});
  const agents = await installed();
  const options = models.map((m) => ({
    value: m.id,
    label: m.name || m.id,
    ref: m.id,
    group: m.providerName,
  }));
  function fields(p: Row = {}) {
    return [
      { key: "model", label: "模型", value: p.model ?? "", options },
      {
        key: "effort",
        label: "思考等级",
        value: p.effort ?? "",
        options: ["", "low", "medium", "high"].map((value) => ({
          value,
          label: value || "默认",
        })),
      },
    ];
  }
  if (path === "state" || path === "agents/rescan")
    return {
      agents: agents.map((a) => ({
        ...a,
        wired: !!prefs[a.id]?.wired,
        fields: fields(prefs[a.id]).slice(
          0,
          ["pi", "claude"].includes(a.id) ? 2 : 1,
        ),
      })),
      profiles: Object.entries(profiles).map(([name, v]) => ({
        name,
        inUse: JSON.stringify(v.prefs) === JSON.stringify(prefs),
        agents: Object.entries<Row>(v.prefs).map(([id, a]) => ({
          id,
          fields: fields(a).map(({ key, value }) => ({ key, value })),
        })),
        library: {
          skills: v.library.skills.length,
          servers: v.library.servers.length,
          instructions: !!v.library.instructions?.agents.length,
        },
      })),
    };
  if (path.startsWith("profile/")) {
    const name = label(b.name);
    const has = Object.hasOwn(profiles, name);
    if (path === "profile/save") {
      if (has && !b.overwrite) throw Error("已有同名方案");
      if (!has && b.overwrite) throw Error("方案已不存在");
      profiles[name] = { prefs, library: await snapshot() };
    } else {
      if (!has) throw Error("方案已不存在");
      if (path === "profile/rename") {
        const to = label(b.to);
        if (Object.hasOwn(profiles, to)) throw Error("已有同名方案");
        profiles[to] = profiles[name];
        delete profiles[name];
      } else if (path === "profile/delete") delete profiles[name];
      else if (path === "profile/use") {
        const snap = profiles[name];
        for (const id of new Set([
          ...Object.keys(prefs),
          ...Object.keys(snap.prefs),
        ]))
          await syncAgent(id, snap.prefs[id] ?? {}, models);
        await apply(snap.library);
        await save(pathFor("agents"), snap.prefs);
        return { ok: true };
      }
    }
    await save(pathFor("profiles"), profiles);
    return { ok: true };
  }
  const id = path === "set" ? b.agent : path.split("/")[2];
  if (!agents.some((a) => a.id === id)) throw Error("未找到 Agent");
  const p = (prefs[id] ??= {});
  if (path === "set") {
    const field = fields(p).find((f) => f.key === b.field);
    if (!field?.options.some((o) => o.value === b.value))
      throw Error("选项已失效");
    p[field.key] = b.value;
  } else {
    p.wired = path.startsWith("agents/connect/");
    if (p.wired && !models.length) throw Error("请先添加供应商和模型");
    if (p.wired && !models.some((m) => m.id === p.model))
      p.model = models[0].id;
  }
  await syncAgent(id, p, models);
  await save(pathFor("agents"), prefs);
  return { ok: true };
}
