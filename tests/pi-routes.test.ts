import assert from "node:assert/strict";
import { agentCatalogPatch, paseoModelId, piRoutePatch } from "../server/pi-routes.ts";

const group = {id:"group/001", name:"Daily", routeGroup:true};
const flash = {id:"deepseek/deepseek-flash", name:"deepseek-flash"};
const id = "magpie-ts/group/001";
const flashId = "magpie-ts/deepseek/deepseek-flash";
const original = {id:"magpie/old",label:"Old",isDefault:true};
const initial = {additionalModels:[original],shownModels:[original.id]};

const created = piRoutePatch(initial,[group])!;
assert.deepEqual(created.shownModels,[id]);
assert.deepEqual(created.additionalModels?.[0],original);
assert.equal(created.additionalModels?.[1].label,"Daily · 路由组");
assert.equal(piRoutePatch(created,[group]),undefined);

const renamed = piRoutePatch(created,[{...group,name:"New"}])!;
assert.equal(renamed.additionalModels?.[1].label,"New · 路由组");
assert.equal(renamed.shownModels,undefined);

const cleared = piRoutePatch(created,[])!;
assert.deepEqual(cleared.additionalModels,[original]);
assert.deepEqual(cleared.shownModels,[]);

assert.deepEqual(piRoutePatch({},[group])?.shownModels,[id]);
assert.deepEqual(piRoutePatch({shownModels:[]},[group])?.shownModels,[id]);

const hidden = piRoutePatch({...created,shownModels:[original.id]},[group])!;
assert.deepEqual(hidden.shownModels,[id]);

const custom = {additionalModels:[{id,label:"Custom"}],shownModels:[id]};
assert.equal(piRoutePatch(custom,[group]),undefined);
assert.equal(piRoutePatch(custom,[]),undefined);

const catalog = agentCatalogPatch("pi", initial, [flash, group], flash.id)!;
assert.deepEqual(catalog.additionalModels?.map(m => m.id), [original.id, flashId, id]);
assert.deepEqual(catalog.shownModels, [flashId, id]);
assert.equal(catalog.additionalModels?.find(m => m.id === flashId)?.isDefault, true);
assert.equal(paseoModelId("claude", flash.id), flash.id);

const claude = agentCatalogPatch("claude", {
  additionalModels: [],
  shownModels: ["cpa/deepseek-v4.1-flash[1m]", "gork/grok-4.7"],
}, [flash, group], flash.id)!;
assert.deepEqual(claude.shownModels, [flash.id, group.id]);
assert.equal(claude.additionalModels?.[0].id, flash.id);

const restored = agentCatalogPatch("pi", catalog, [], undefined, initial.shownModels)!;
assert.deepEqual(restored.additionalModels, [original]);
assert.deepEqual(restored.shownModels, initial.shownModels);
