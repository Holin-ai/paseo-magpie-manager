import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  localResources,
  localSkills,
  masking,
  magpiePlugins,
  magpieTrash,
  usageLogs,
  officialApi,
  reconcilePiCatalog,
  panelPreferences,
} from "./shared/contracts";
import { scanLocalResources } from "./server/local-resources";
import { scanLocalSkills } from "./server/local-skills";
import { createMasking } from "./server/masking";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { managedEngine as engine } from "./server/engine";
import { managePlugins } from "./server/plugins";
import { clearUsageLogs } from "./server/usage-log";
import { manageTrash, startTrashSweeper } from "./server/trash";
import { preferences, environment, definitions } from "./server/agents";
import { piPublisher, publishedIdSet, paseoModelId } from "./server/pi-routes";
import { catalog, options } from "./server/catalog";
import { runtime, hostAgents, gatewayAddress } from "./server/runtime";

export default function contribute(server: PluginServerContext) {
  server.handle(magpiePlugins, async (input) => {
    await engine.panel();
    return managePlugins(input);
  });
  server.handle(usageLogs, async () => {
    await engine.panel();
    return clearUsageLogs();
  });
  server.handle(magpieTrash, manageTrash);
  const stopTrashSweeper = startTrashSweeper();
  void engine
    .connect()
    .then(() => engine.reconcilePi().catch(() => {
      console.warn("Magpie TS: Agent 私有目录初始化失败，将在打开会话前重试。");
    }))
    .catch(() => console.warn("Magpie TS 启动失败，打开面板时将重试"));
  let resources: ReturnType<typeof scanLocalResources> | undefined;
  server.handle(
    localResources,
    () =>
      (resources ??= scanLocalResources().finally(() => {
        resources = undefined;
      })),
  );
  let scanning: ReturnType<typeof scanLocalSkills> | undefined;
  server.handle(
    localSkills,
    () =>
      (scanning ??= scanLocalSkills().finally(() => {
        scanning = undefined;
      })),
  );
  server.handle(
    masking,
    createMasking(() => engine.panel()),
  );
  server.handle(reconcilePiCatalog, async (_, { paseo }) => {
    await engine.panel();
    await engine.reconcilePi(piPublisher(paseo));
    return { ok: true };
  });
  server.addHook("agent.create.before", async ({ request }) => {
    const config = request.config;
    if (!Object.hasOwn(definitions, config.provider)) return;
    const prefs = (await preferences())[config.provider];
    if (!prefs?.wired || !prefs.model) return;
    const models = options(await catalog());
    const published = publishedIdSet(config.provider, models);
    if (config.model && published.has(config.model)) return;
    return {
      config: {
        ...config,
        model: paseoModelId(config.provider, prefs.model),
        ...(prefs.effort ? { thinkingOptionId: prefs.effort } : {}),
      },
    };
  });
  server.addHook("agent.open.before", async ({ request }, context) => {
    if (
      request.purpose !== "interactive" ||
      !Object.hasOwn(definitions, request.provider)
    )
      return;
    const prefs = (await preferences())[request.provider];
    if (!prefs?.wired) return;
    await engine.connect();
    if (["claude", "pi", "codex"].includes(request.provider)) {
      await engine.reconcilePi(async models => {
        if (context?.paseo) await piPublisher(context.paseo)(models).catch(() => {
          console.warn("Magpie TS: Agent 目录暂未同步，已保留本地接入。");
        });
      });
    }
    return {
      ...request,
      env: {
        ...request.env,
        ...environment(request.provider, prefs),
      },
    };
  });
  let preferenceQueue = Promise.resolve();
  server.handle(
    panelPreferences,
    async ({ theme, language, list, value, add }) => {
      const dir = runtime;
      const file = `${dir}/paseo-panel.json`;
      const readPreferences = async () => {
        const raw = await readFile(file, "utf8").catch((error) => {
          if (error.code === "ENOENT") return "{}";
          throw error;
        });
        const saved = JSON.parse(raw);
        const strings = (items: unknown) =>
          Array.isArray(items)
            ? items.filter((item) => typeof item === "string")
            : [];
        return {
          hostAgents,
          gatewayAddress: gatewayAddress(),
          language: saved.language === "en" ? ("en" as const) : ("zh" as const),
          theme:
            saved.theme === "light" || saved.theme === "dark"
              ? saved.theme
              : "system",
          models: strings(saved.models),
          skills: strings(saved.skills),
          recent: strings(saved.recent),
        };
      };
      if (theme || language || (list && value)) {
        const pending = preferenceQueue.then(async () => {
          const saved = await readPreferences();
          if (theme) saved.theme = theme;
          if (language) saved.language = language;
          if (list && value) {
            const rest = saved[list].filter((item) => item !== value);
            saved[list] = add ? [value, ...rest] : rest;
            if (list === "recent") saved.recent = saved.recent.slice(0, 12);
          }
          await mkdir(dir, { recursive: true });
          await writeFile(`${file}.tmp`, JSON.stringify(saved), {
            mode: 0o600,
          });
          await rename(`${file}.tmp`, file);
        });
        preferenceQueue = pending.catch(() => {});
        await pending;
      }
      await preferenceQueue;
      return readPreferences();
    },
  );
  server.handle(officialApi, async ({ path, method, body }, context) => {
    if (path.startsWith("plugins/"))
      return { ok: false, error: "请通过插件面板操作" };
    if (
      [
        "settings",
        "masking/records",
        "masking/preview",
        "settings/redact-rules",
      ].includes(path.split("?")[0])
    ) {
      return { ok: false, error: "请通过脱敏面板操作" };
    }
    if (path.split("?")[0] === "usage/clear")
      return { ok: false, error: "请通过用量面板备份并清空日志" };
    try {
      const data = await (await engine.panel())(path, method, body, piPublisher(context.paseo));
      return { ok: true, data, error: null };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  });
  return () => {
    stopTrashSweeper();
    return engine.close();
  };
}
