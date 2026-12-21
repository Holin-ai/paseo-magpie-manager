import { icons } from "./icons.ts";
import {
  init,
  load,
  save,
  pathFor,
  serial,
  version,
  type Row,
} from "./runtime.ts";
import { allowed } from "./routes.ts";
import { Gateway } from "./gateway.ts";
import {
  catalog,
  options,
  groups,
  publicProvider,
  changeCatalog,
} from "./catalog.ts";
import { agentApi, preferences, syncAgent } from "./agents.ts";
import type { PublishPi } from "./pi-routes.ts";
import { library, snapshot, applyLibrary } from "./library.ts";
import { sessions } from "./sessions.ts";
import { extensions } from "./extensions.ts";
import { logs, masks, entries } from "./logs.ts";
import { preview, validateRules } from "./redaction.ts";
import { listQuotas, refreshQuota } from "./quotas.ts";
export type Api = (
  path: string,
  method?: string,
  body?: unknown,
  publishPi?: PublishPi,
) => Promise<any>;
const file = pathFor("settings");
const settings = () => load<Row>(file, {});
export class Engine {
  readonly version = version;
  private gateway = new Gateway();
  private closed = false;
  private startup?: Promise<void>;
  private write = serial();
  async connect(): Promise<Api> {
    if (this.closed) throw Error("插件已关闭");
    if (!this.gateway.running) {
      this.startup ??= this.write(async () => {
        await init();
        await this.gateway.start(!!(await settings()).lan);
      }).finally(() => {
        this.startup = undefined;
      });
      await this.startup;
    }
    if (this.closed) throw Error("插件已关闭");
    return this.request;
  }
  async panel(): Promise<Api> {
    try {
      return await this.connect();
    } catch (e) {
      if (this.closed || !this.gateway.failure) throw e;
      return this.request;
    }
  }
  async close() {
    this.closed = true;
    await this.write(() => this.gateway.close());
  }
  // Startup, session opens and edits share the same writer. An older snapshot
  // must never overwrite a newer save, including during a plugin reload.
  async reconcilePi(publish?: PublishPi) {
    return this.write(async () => {
      if (this.closed) throw Error("插件已关闭");
      const prefs = await preferences();
      const models = options(await catalog());
      for (const id of ["claude", "pi", "codex", "opencode"]) {
        if (prefs[id]?.wired) await syncAgent(id, prefs[id], models);
        else if (prefs[id]) await syncAgent(id, { ...prefs[id], wired: false }, models);
      }
      await publish?.(models);
    });
  }
  private request: Api = async (route, method = "GET", body, publishPi) => {
    if (this.closed || !allowed(route, method))
      throw Error("插件已关闭或路径未开放");
    const [path, query] = route.split("?");
    const q = new URLSearchParams(query);
    const b: Row =
      body && typeof body === "object" && !Array.isArray(body) ? body : {};
    const publish = async (result: Row, models: Row[]) => {
      if (!publishPi) return result;
      try {
        await publishPi(models);
        return result;
      } catch {
        // The local commit succeeded. Do not ask the editor to create it twice.
        const notice = "Paseo 的 Agent 模型目录未同步，请在 Agent 页点击刷新。";
        if (path === "agents/rescan") throw Error(notice);
        return { ...result, notice };
      }
    };
    const dispatch = async (): Promise<any> => {
      if (path.startsWith("icons/")) return icons(path, method, b);
      if (path.startsWith("library")) return library(path, q, b);
      if (path.startsWith("sessions")) return sessions(path, q, b);
      if (path.startsWith("plugins")) return extensions(path, b);
      if (path === "usage/quotas") return listQuotas();
      if (path === "usage/quotas/refresh")
        return refreshQuota(q.get("provider") || "");
      if (
        path === "context" ||
        path.startsWith("usage") ||
        path.startsWith("gateway/")
      )
        return logs(path, q);
      if (path === "masking/preview") return preview(await settings(), b.text);
      if (path.startsWith("masking/")) return masks(path, q);
      const c = await catalog();
      if (path === "providers")
        return {
          presets: [
            {
              id: "anthropic",
              icon: "claude",
              name: "Anthropic",
              anthropic: "https://api.anthropic.com",
            },
            {
              id: "openai",
              name: "OpenAI",
              icon: "openai",
              responses: "https://api.openai.com/v1",
            },
          ],
          providers: c.providers.map(publicProvider),
          gateway: {
            ...this.gateway.info(),
            models: options(c).length,
            calls: (await entries("usage")).slice(0, 20),
            groups: groups(c).map((g) => ({ ...g, id: g.ref })),
          },
          plugins: [],
        };
      if (path === "upstream")
        return {
          providers: c.providers.map(publicProvider),
          ...this.gateway.info(),
        };
      if (/^(provider\/|groups|caller-keys)/.test(path)) {
        const result = await changeCatalog(c, path, b);
        if (/^(provider\/(save|off|on|delete)|groups\/)/.test(path)) {
          const prefs = await preferences();
          const models = options(c);
          if (path === "groups/save" && b.from && b.from !== b.id &&
              prefs.pi?.wired && prefs.pi.model === `group/${b.from}`) {
            prefs.pi.model = `group/${b.id}`;
            await save(pathFor("agents"), prefs);
          }
          for (const id of ["claude", "pi", "codex", "opencode"])
            if (prefs[id]?.wired) await syncAgent(id, prefs[id], models);
          return publish(result, models);
        }
        return result;
      }
      if (path.startsWith("settings")) {
        const s = await settings();
        if (method === "POST") {
          if (path === "settings/lan") {
            if (typeof b.on !== "boolean") throw Error("请指定局域网开关");
            const previous = !!s.lan;
            try {
              await this.gateway.start(b.on);
              s.lan = b.on;
              await save(file, s);
            } catch (e) {
              await this.gateway.start(previous).catch(() => {});
              throw e;
            }
          } else {
            if (path === "settings/redact-rules") {
              validateRules(b.rules);
              s.redactRules = b.rules;
            } else {
              for (const key of [
                "redact",
                "redactPersonal",
                "redactWords",
                "theme",
                "lang",
              ])
                if (Object.hasOwn(b, key)) s[key] = b[key];
            }
            await save(file, s);
          }
        }
        return {
          ...s,
          unmaskedProviders: c.providers
            .filter((p) => p.unredacted)
            .map(({ id, name }) => ({ id, name })),
        };
      }
      if (/^(state$|agents\/|profile\/|set$)/.test(path)) {
        if (
          (path.startsWith("agents/connect/") || path === "profile/use") &&
          !this.gateway.running
        )
          throw Error(this.gateway.failure || "网关未运行");
        const models = options(c);
        const result = await agentApi(path, b, models, snapshot, applyLibrary);
        if (path === "agents/rescan" || path === "profile/use" ||
            path.startsWith("agents/connect/") || path.startsWith("agents/disconnect/") ||
            path === "set") {
          if (path === "agents/rescan") {
            const prefs = await preferences();
            for (const id of ["claude", "pi", "codex", "opencode"])
              if (prefs[id]?.wired) await syncAgent(id, prefs[id], models);
          }
          return publish(result, models);
        }
        return result;
      }
      throw Error("暂不支持此操作");
    };
    return method === "POST" ? this.write(dispatch) : dispatch();
  };
}
export const managedEngine = new Engine();
export const officialRequest: Api = async (...args) =>
  (await managedEngine.panel())(...args);
