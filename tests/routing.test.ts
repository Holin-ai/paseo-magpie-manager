import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { draftIssue, editDraft, memberChoices, suggestId, updateDraft, type EditorCatalog, type GroupRow } from "../client/routing-draft.ts";

const home = await mkdtemp(join(tmpdir(), "magpie-routing-"));
process.env.HOME = home;
const { catalog, changeCatalog } = await import("../server/catalog.ts");
const save = async (body: object) => changeCatalog(await catalog(), "groups/save", body);
const get = async () => {
  const result = await changeCatalog(await catalog(), "groups", {});
  assert.ok("groups" in result && Array.isArray(result.groups));
  return result as EditorCatalog & { groups: GroupRow[] };
};
try {
  const c = await catalog();
  c.providers.push({ id: "local", models: [{id: "small", on: true}, {id: "large", on: true}] });
  const base = { id: "route", name: "Test", members: ["local/small"], match: ["local/*"] };
  await changeCatalog(c, "groups/save", base);
  const catalog1 = await get();
  const [row] = catalog1.groups;
  assert.equal(suggestId("中文", catalog1.groups), "route-2");
  assert.equal(suggestId(" Daily  Chat ", []), "daily-chat");
  assert.deepEqual(row.members, ["local/small","local/large"]);
  const draft = editDraft(row);
  assert.deepEqual(draft.members, base.members);
  await save({...draft, from: row.id, name: "Renamed"});
  assert.deepEqual((await catalog()).groups[0].members,base.members);
  assert.equal((await catalog()).groups[0].from,undefined);

  const picked = updateDraft({...draft, members: row.members}, {routing: "manual"});
  assert.equal(picked.pick,"local/small");
  const fallback = updateDraft(picked, {off:["local/small"]});
  assert.equal(fallback.pick,"local/large");
  const removed = updateDraft({...fallback, weights:{"local/large":2}}, {members:["local/small"], match:[]});
  assert.equal(removed.pick,undefined);
  assert.deepEqual(removed.weights,{});
  assert.match(draftIssue(removed, [],row.id),/启用/);
  await assert.rejects(save(removed),/启用/);
  await assert.rejects(save({...fallback,pick:"local/small"}),/已启用/);
  await assert.rejects(save({...draft,routing:"weight",weights:{"local/small":0}}),/权重/);
  await assert.rejects(save({...draft,match:["re:["]}),/正则/);
  await save({id:"middle",name:"Middle",members:["group/route"]});
  await save({id:"outer",name:"Outer",members:["group/middle"]});
  const catalog2 = await get();
  assert.deepEqual(memberChoices(catalog2).map(m=>m.id),row.members);
  assert.ok(!memberChoices(catalog2).some(m => m.id.startsWith("group/")));
  const cycle = {...draft, members:["group/outer"]};
  assert.match(draftIssue(cycle,catalog2.groups,row.id),/循环/);
  await assert.rejects(save(cycle),/循环/);
  assert.deepEqual((await catalog()).groups[0].members,base.members);
} finally {
  await rm(home,{recursive:true,force:true});
}
