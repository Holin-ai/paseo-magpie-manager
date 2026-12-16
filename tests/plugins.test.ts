import {strict as assert} from 'node:assert';
const modulePath='../server/plugins.ts';
const {parsePluginTable,parsePluginJson,pageUrlFor}=await import(modulePath);

// `magpie plugin ls` 的真实表格（含未登录状态与页面行）
const table=parsePluginTable([
  '/opt/magpie/plugins/example-channel  on',
  '  page  Example Channel (runs a local service that can read local files)',
  '  channel (Channel, 8 models)  not signed in · magpie plugin login channel',
  '/opt/magpie/plugins/example-hooks  off',
  '  hooks (Quiet, 2 models)  signed in',
].join('\n'));
const channel=table.get('/opt/magpie/plugins/example-channel');
assert.ok(channel);
assert.equal(channel.enabled,true);
assert.equal(channel.pageTitle,'Example Channel');
assert.deepEqual(channel.providers.map((p:{id:string;name:string;models:number|null;signedIn:boolean})=>[p.id,p.name,p.models,p.signedIn]),[['channel','Channel',8,false]]);
assert.equal(channel.providers[0].loginCommand,'magpie plugin login channel');
const quiet=table.get('/opt/magpie/plugins/example-hooks');
assert.ok(quiet);
assert.equal(quiet.enabled,false);
assert.equal(quiet.pageTitle,null);
assert.equal(quiet.providers[0].signedIn,true);

// 杂音行不进表；没有开关列的行也不开新块
const noisy=parsePluginTable(['magpie: usage: magpie plugin [list]','  stray (X, 1 model)  signed in'].join('\n'));
assert.equal(noisy.size,0);

// 单数 model 也要认
const single=parsePluginTable(['/p/one  on','  one (One, 1 model)  signed in'].join('\n'));
assert.equal(single.get('/p/one').providers[0].models,1);

// `--json` 前面混日志
const json=parsePluginJson([
  '2026/12/15 18:25:56 plugin: host starts with no proxy',
  '{"loaded":[{"spec":"/opt/magpie/plugins/example-channel","provides":["channel"],"files":[]}],',
  ' "plugins":[{"spec":"/opt/magpie/plugins/example-channel","options":{"servicePort":3999}}],',
  ' "providers":[{"id":"channel","spec":"/opt/magpie/plugins/example-channel","name":"Channel"}],',
  ' "bunVersion":"1.4.5"}',
].join('\n'));
assert.ok(json);
assert.equal(json.plugins[0].options.servicePort,3999);
assert.equal(json.providers[0].id,'channel');
assert.deepEqual(json.loaded[0].provides,['channel']);
assert.equal(json.bunVersion,'1.4.5');
assert.equal(parsePluginJson('no json here'),null);

// 端口取值：只认合法端口，绝不回落到 web 的 3430
assert.equal(pageUrlFor(3999),'http://127.0.0.1:3999/');
assert.equal(pageUrlFor(3999,'0.0.0.0'),'http://0.0.0.0:3999/');
for(const bad of [null,undefined,0,-1,70000,NaN,Infinity,'3999'])assert.equal(pageUrlFor(bad),null);

console.log('PASS plugins: table parsing, signed-in state, json preamble, page url bounds');
