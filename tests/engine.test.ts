import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";

const home = await mkdtemp(join(tmpdir(), "magpie-ts-test-"));
process.env.HOME = home;
process.env.MAGPIE_BIN = "/should/never/be/used";
process.env.MAGPIE_WEB_ORIGIN = "http://127.0.0.1:1";
process.env.MAGPIE_ADDR = "127.0.0.1:2";
process.env.CODEX_HOME = join(home, "old");
process.env.HTTPS_PROXY = process.env.HTTP_PROXY = "http://127.0.0.1:1";
process.env.NO_PROXY = "localhost,127.0.0.1";
const { Engine } = await import("../server/" + "engine.ts") as typeof import("../server/engine");
const { runtime, agentHome, runtimeEnv } = await import("../server/" + "runtime.ts") as typeof import("../server/runtime");
const engine = new Engine();
const block = createServer();
try {
  assert.equal(runtimeEnv().MAGPIE_ADDR, undefined);
  assert.equal(runtimeEnv().CODEX_HOME, undefined);
  assert.equal(runtimeEnv().MAGPIE_WEB_ORIGIN, undefined);
  assert.equal(runtimeEnv().HOME, agentHome);
  assert.notEqual(agentHome, home);
  await mkdir(agentHome, {recursive:true});
  await mkdir(join(runtime,"data"));
  await writeFile(join(runtime,"data/settings.json"),'{"noAutoUpdate":true,"port":8888}');
  await new Promise<void>((resolve,reject) => block.once("error",reject).listen(8888,"127.0.0.1",resolve));
  await assert.rejects(engine.connect(), /8888/);
  const panel=await engine.panel();
  const offline=await panel('providers');
  assert.equal(offline.gateway.running,false);assert.match(offline.gateway.error,/8888/);
  assert.ok(Array.isArray((await panel('state')).agents));
  await assert.rejects(panel('agents/connect/pi','POST',{}),/8888/);
  await new Promise<void>(resolve => block.close(() => resolve()));
  assert.equal((await import("../server/runtime.ts")).gatewayAddress(), "127.0.0.1:8888");
  const [request, other] = await Promise.all([engine.connect(), engine.connect()]);
  assert.equal(request, other);
  assert.equal(engine.version, JSON.parse(await readFile("package.json", "utf8")).version);
  const gateway=await fetch("http://127.0.0.1:8888").then(r=>r.json());
  assert.equal(gateway.name,"paseo-magpie-manager");
  assert.equal(gateway.serves,"paseo-magpie-manager");
  assert.equal(gateway.version,engine.version);
  for (const path of ["cli","update","update/check","restart","settings/update-hook","plugins/update"]){
    await assert.rejects(request(path));
    await assert.rejects(request(path,"POST",{}));
  }
  for(const path of ["/api/state","/api/plugins","/api/cli","/api/update","/deepseek-chat/","/deepseek-chat/models"]){
    assert.equal((await fetch("http://127.0.0.1:8888"+path)).ok,false);
  }
  console.log("PASS Magpie TS process identity, no web management or application update routes");
  for (const path of ["state","providers","settings","context","masking/summary","caller-keys","upstream","plugins","groups","library","sessions/manage","usage?period=1d","usage/quotas", "usage/requests?period=30d&limit=50","usage/heatmap","gateway/history","gateway/trace?after=0","library/rtk"]) {
    const data = await request(path);
    assert.ok(data != null, path);
    if (path === "state") assert.ok(Array.isArray(data.agents));
    if (path === "providers") {
      assert.ok(Array.isArray(data.providers));
      assert.equal(data.gateway.url, "http://127.0.0.1:8888");
      assert.equal(data.gateway.lan, false);
      assert.ok(data.gateway.mine&&data.gateway.running);
    }
    if (path.startsWith("icons")) assert.ok(data.svg.includes("<svg"));
    console.log("PASS",path);
  }
  const attempts = await Promise.allSettled([1,2].map(() => request("profile/save","POST",{name:"next-test"})));
  assert.equal(attempts.filter(a=>a.status==="fulfilled").length,1);
  await assert.rejects(request("profile/save","POST",{name:"next-test"}), /同名/);
  await assert.rejects(request("profile/rename","POST",{name:"next-test",to:" "}), /名称/);
  await request("profile/save","POST",{name:"other"});
  await assert.rejects(request("profile/rename","POST",{name:"next-test",to:"other"}));
  await request("profile/rename","POST",{name:"next-test",to:" 方案甲 "});
  await assert.rejects(request("profile/save","POST",{name:"next-test",overwrite:true}), /不存在/);
  await request("profile/save","POST",{name:"方案甲",overwrite:true});
  await request("profile/rename","POST",{name:"方案甲",to:"next-test"});
  await request("profile/delete","POST",{name:"other"});
  assert.ok((await request("state")).profiles.some((p:{ name: string }) => p.name === "next-test"));
  await request("profile/use","POST",{name:"next-test"});
  await request("profile/delete","POST",{name:"next-test"});
  assert.equal((await request("state")).profiles?.length ?? 0,0);
  await assert.rejects(request("profile/use","POST",{name:"next-test"}), /不存在/);
  await assert.rejects(request("profile/delete"));
  await assert.rejects(request("profile/rename"));
  await assert.rejects(request("profile/unknown","POST",{name:"other"}));
  await assert.rejects(request("quit"));
  await engine.close();
  await assert.rejects(engine.connect(), /关闭/);
  await assert.rejects(fetch("http://127.0.0.1:8888"));
  console.log("PASS isolated profile create, rename, overwrite, use, delete, conflict checks, port collision, concurrent startup and cleanup");
} finally {
  if (block.listening) block.close();
  await engine.close();
  await rm(home, { recursive: true, force: true });
}
