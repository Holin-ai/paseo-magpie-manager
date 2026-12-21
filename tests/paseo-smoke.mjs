import assert from "node:assert/strict";
import {createHostClient} from "@getpaseo/client/node";
const socket = process.env.PASEO_LISTEN;
assert.match(socket, /^\/tmp\/paseo-ts-test\.[a-zA-Z0-9]+\/daemon\.sock$/);
const client = createHostClient(socket, {clientId:"magpie-ts-test", clientType:"cli", connectTimeoutMs:5000, reconnect:{enabled:false}});
const call = (method, body) => client.invokePluginRpc("paseo-magpie-manager","magpie-ts."+method,body);
try {
  await client.connect();
  const host = false;

  const fs=await import('node:fs/promises');
  const original=process.env.HOME;
  for(const [file,body] of [['.config/opencode/opencode.jsonc','{/*test*/"mcp":{"jsonc-check":{"type":"local","command":["true"]}}}'],['.hermes/config.yaml','mcp_servers:\n  yaml-check:\n    command: "true"\n']]){
    const full=original+'/'+file;
    await fs.mkdir(full.slice(0,full.lastIndexOf('/')),{recursive:true});await fs.writeFile(full,body);
  }
  const resources=await call("local-resources",{});
  for(const name of ['jsonc-check','yaml-check'])assert.ok(JSON.stringify(resources).includes(name),name);
  assert.ok(Array.isArray(resources.items));
  const prior = await call("panel.preferences",{});
  assert.equal(prior.hostAgents, host);
  assert.deepEqual(prior.models, process.argv[2] === "return" ? ["demo"] : []);
  const pref = await call("panel.preferences", {theme:"dark", language:"en", list:"models", value:"demo", add:true});
  assert.equal(pref.hostAgents,host);
  assert.equal(pref.theme,"dark");
  assert.equal((await call("panel.preferences",{})).language,"en");
  assert.deepEqual((await call("panel.preferences",{})).models,["demo"]);
  await assert.rejects(call("update",{action:"status"}));
  const state = await call("official",{path:"state", method:"GET"});
  assert.ok(state.ok, state.error);
  assert.ok(Array.isArray(state.data.agents));
  await assert.rejects(call("compat",{action:"check"}));
  const plugins = await call("plugins",{action:"list"});
  assert.ok(plugins.ok, plugins.error);
  const { stat } = await import("node:fs/promises");
  const root = process.env.HOME + "/.local/share/paseo-magpie-manager";
  await assert.rejects(stat(root+"/web-key"));
  assert.equal("webPluginsUrl" in plugins,false);
  const trash = await call("trash",{action:"list"});
  assert.ok(trash.ok, trash.error);
  assert.deepEqual(trash.items,[]);
  const {writeFile,readFile} = await import("node:fs/promises");
  const dir = root+"/data";
  const log = dir + "/usage.jsonl";
  const sample = '{"model":"example"}\n';
  await writeFile(log, sample);
  assert.equal((await call("official",{path:"usage/clear",method:"POST"})).ok, false);
  const cleared = await call("usage.logs",{action:"clear"});
  assert.ok(cleared.ok, cleared.error);
  assert.ok(cleared.backup.startsWith(log+".bak-"));
  assert.equal(await readFile(cleared.backup,"utf8"),sample);
  assert.equal(await readFile(log,"utf8"),"");
  assert.equal(JSON.parse(await readFile(dir+"/settings.json","utf8")).port,8888);
  assert.ok(!cleared.message.includes("失败"));
  console.log("PASS language, local service entries, trash, usage backup and clear");
  if (!process.argv[2]) {
    await call("panel.preferences",{language:"zh",theme:"system"});
    const {default:renderPages} = await import("./panel-render.cjs");
    await renderPages((method,input)=>client.invokePluginRpc("paseo-magpie-manager",method,input));
  }
  const readMasking=()=>call("masking",{action:"read",days:7});
  assert.equal((await readMasking()).settings.redact,process.argv[2]==="return");
  const changed=await call("masking",{action:"set",field:"redact",on:true});
  assert.ok(changed.settings.redact);
  const rules=[{kind:'DEMO',regex:'sample_[0-9]+'}];
  if(!process.argv[2])await call('masking',{action:'rules',previous:[],rules});
  const checked=await call('masking',{action:'preview',text:'sample_12345'});
  assert.match(checked.preview.text,/\{\{DEMO_/);
  assert.ok(!checked.preview.text.includes('sample_12345'));
  console.log('PASS release includes working JSONC, YAML and RE2 parsers');
  assert.equal((await call("official",{path:"masking/records?limit=20",method:"GET"})).ok,false);
  assert.equal((await call("official",{path:"masking/value?p=sample",method:"GET"})).ok,false);
  const invalid = await call("official",{path:"quit", method:"GET"});
  assert.equal(invalid.ok,false);
  console.log("PASS Paseo RPC preferences, engine version, state and rejection of unlisted paths");
} finally {
  await client.close();
}
