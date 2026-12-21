import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { isDeepStrictEqual } from "node:util";
import { load, pathFor, save, type Row } from "./runtime.ts";
import { preferences } from "./agents.ts";

type Model = {
  id: string; label: string; description?: string; isDefault?: boolean;
  thinkingOptions?: {id: string; label: string; isDefault?: boolean}[];
};
type Override = { additionalModels?: Model[]; shownModels?: string[] };
type CatalogModel = { id: string; name?: string; routeGroup?: boolean };
const asCatalog = (models: Row[]) => models.filter((m): m is CatalogModel => typeof m.id === "string");
type ShownBackup = Record<string, string[] | null>;

export const catalogProviders = ["claude", "pi", "codex"] as const;
const marker = (id: string) => `Magpie TS · ${id}`;
const thinkingOptions = ["off", "minimal", "low", "medium", "high"].map(id => ({
  id, label: id[0].toUpperCase() + id.slice(1), ...(id === "medium" ? { isDefault: true } : {}),
}));
const backupFile = () => pathFor("paseo-shown-backup");

export function paseoModelId(provider: string, modelId: string) {
  return provider === "pi" ? `magpie-ts/${modelId}` : modelId;
}

export function publishedModels(provider: string, models: CatalogModel[], selected?: string): Model[] {
  return models.map(model => {
    const id = paseoModelId(provider, model.id);
    return {
      id,
      label: model.routeGroup ? `${model.name || model.id} · 路由组` : (model.name || model.id),
      description: marker(id),
      thinkingOptions,
      ...(selected && model.id === selected ? { isDefault: true } : {}),
    };
  });
}

const owned = (model: Model) => model.description === marker(model.id);

// Paseo discovers Claude/Pi/Codex before agent.open.before supplies the private
// home. Publish Magpie TS model metadata into each wired provider catalog.
export function agentCatalogPatch(
  provider: string,
  current: Override,
  models: CatalogModel[],
  selected?: string,
  restoreShown?: string[] | null,
): Override | undefined {
  const previous = current.additionalModels ?? [];
  const ownedIds = new Set(previous.filter(owned).map(m => m.id));
  const keep = previous.filter(m => !ownedIds.has(m.id));
  const existing = new Set(keep.map(m => m.id));
  const published: Model[] = [];
  for (const model of publishedModels(provider, models, selected)) {
    if (existing.has(model.id)) continue;
    existing.add(model.id);
    published.push(model);
  }
  const additionalModels = [...keep, ...published];
  const patch: Override = {};
  if (!isDeepStrictEqual(previous, additionalModels)) patch.additionalModels = additionalModels;

  if (!models.length) {
    if (restoreShown !== undefined) {
      const shown = restoreShown?.length ? restoreShown : [];
      if (!isDeepStrictEqual(shown, current.shownModels ?? [])) patch.shownModels = shown;
    } else if (current.shownModels?.length) {
      const shown = current.shownModels.filter(id => !ownedIds.has(id));
      if (!isDeepStrictEqual(shown, current.shownModels)) patch.shownModels = shown;
    }
    return Object.keys(patch).length ? patch : undefined;
  }

  const publishedIds = [...new Set(models.map(model => paseoModelId(provider, model.id)))]
    .filter(id => additionalModels.some(model => model.id === id));
  const hidden = new Set(
    current.shownModels?.length
      ? [...ownedIds].filter(id => !current.shownModels!.includes(id))
      : [],
  );
  // A wired Magpie TS agent must not keep Magpie original / native leftovers in
  // the allowlist; those IDs are absent from the private home.
  const visible = publishedIds.filter(id => !hidden.has(id));
  // An empty allowlist means "show all" in Paseo. Keep the Magpie TS catalog
  // visible rather than reopening native leftovers.
  const shown = visible.length ? visible : publishedIds;
  if (!isDeepStrictEqual(shown, current.shownModels ?? [])) patch.shownModels = shown;
  return Object.keys(patch).length ? patch : undefined;
}

// Kept for the earlier group-only tests and call sites.
export function piRoutePatch(pi: Override, groups: { id: string; name: string }[]): Override | undefined {
  return agentCatalogPatch("pi", pi, groups.map(group => ({ ...group, routeGroup: true })));
}

export type PublishPi = (models: Row[]) => Promise<void>;
export function piPublisher(paseo: PluginHandlerContext["paseo"]): PublishPi {
  return async models => {
    const prefs = await preferences();
    const backup = await load<ShownBackup>(backupFile(), {});
    const { config } = await paseo.config.get();
    const providers: Record<string, Override> = {};
    let backupChanged = false;
    for (const provider of catalogProviders) {
      const current = (config.providers?.[provider] ?? {}) as Override;
      const wired = !!prefs[provider]?.wired;
      if (wired && !Object.hasOwn(backup, provider)) {
        backup[provider] = current.shownModels?.length ? [...current.shownModels] : null;
        backupChanged = true;
      }
      const patch = agentCatalogPatch(
        provider,
        current,
        wired ? asCatalog(models) : [],
        prefs[provider]?.model,
        wired ? undefined : backup[provider],
      );
      if (patch) providers[provider] = patch;
      if (!wired && Object.hasOwn(backup, provider)) {
        delete backup[provider];
        backupChanged = true;
      }
    }
    if (backupChanged) await save(backupFile(), backup);
    if (Object.keys(providers).length) await paseo.config.patch({ providers });
  };
}

export function publishedIdSet(provider: string, models: Row[]) {
  return new Set(asCatalog(models).map(model => paseoModelId(provider, model.id)));
}
