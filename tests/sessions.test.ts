import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = await mkdtemp(join(tmpdir(), "magpie-sessions-"));
process.env.HOME = home;
process.env.PATH = home;
const { Engine } = await import("../server/engine.ts");
const { agentHome, data } = await import("../server/runtime.ts");
const engine = new Engine();
const upstream = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (JSON.parse(raw).stream) {
    res.setHeader("content-type", "text/event-stream");
    for (const delta of ["stream ", "sk-fiction", "al123456"]) {
      res.write(`data: ${JSON.stringify({type:"response.output_text.delta", delta})}\n\n`);
    }
    res.end('data: {"type":"response.completed","response":{"output_text":"duplicate"}}\n\n');
  } else {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({choices:[{message:{content:"plain reply", reasoning:"omit-me"}}]}));
  }
});

try {
  await symlink(process.execPath, join(home, "codex"));
  for (const base of [home, agentHome]) {
    const dir = join(base, ".codex/sessions/2026/12/01");
    await mkdir(dir, {recursive:true});
    const host = base === home;
    const lines = [
      {type:"session_meta", payload:{id:"same-id", cwd:"/project"}},
      {type:"event_msg", payload:{type:"user_message", message:host ? "local" : "private"}},
      {type:"event_msg", payload:{type:"agent_message", message:"reply"}},
      {type:"response_item",payload:{role:"developer", content:[{text:"instructions"}]}},
      ...host ? [] : [{type:"response_item",payload:{
        role:"user", content:[{text:"<environment_context>cwd</environment_context>"}],
      }}],
      ...host ? [] : ["user","assistant"].map(role => ({type:"response_item",payload:{
        type:"message", role, content:[{text:role === "user" ? "private" : "reply"}],
      }})),
    ];
    await writeFile(join(dir, "sample.jsonl"), lines.map(x=>JSON.stringify(x)).join("\n"));
  }
  await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve));
  const address = upstream.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}`;
  const api = await engine.connect();
  const post = (path:string, body:unknown) => api(path, "POST", body);
  const list = async (agent:string) => (await api(`sessions/manage?agent=${agent}`)).sessions;
  const transcript = (agent:string,id:string) => api(`sessions/transcript?agent=${agent}&id=${encodeURIComponent(id)}`);
  assert.equal((await list("codex")).length, 1);
  assert.equal((await transcript("codex","same-id")).parts.length,2);
  await post("sessions/reads",{hostAgents:{codex:true}});
  const both = await list("codex");
  assert.equal(both.length,2);
  const local = both.find((s:{read_only?:boolean})=>s.read_only);
  assert.equal(local.title,"local");
  assert.equal(local.deletable,false);
  assert.ok(!local.resume && !local.carry.length);
  assert.notEqual(local.id,"same-id");
  assert.equal((await transcript("codex",local.id)).parts[1].text,"reply");
  assert.deepEqual((await post("sessions/delete",{agent:"codex",ids:[local.id]})).deleted,[]);
  await assert.rejects(post("sessions/carry",{agent:"codex",id:local.id,to:"codex"}));
  await post("sessions/reads",{hostAgents:{codex:false}});
  await assert.rejects(transcript("codex",local.id));
  assert.equal((await list("codex"))[0].title,"private");

  await post("provider/save",{id:"one", name:"Test", key:"fixture", baseAPI:"chat",
    chat:url, responses:url, models:["demo"], new:true});
  const send = async (stream:boolean) => {
    const payload = stream ? {input:"stream question",stream} : {messages:[
      {role:"system",content:"omit-me"},{role:"user",content:"omit-me"},
      {role:"user",content:"question test@example.org"},
    ]};
    const r = await fetch("http://127.0.0.1:8888/v1/"+(stream?"responses":"chat/completions"),{
      method:"POST",headers:{authorization:"Bearer magpie"},
      body:JSON.stringify({model:"one/demo",...payload}),
    });
    assert.equal(r.status,200);
    await r.text();
  };
  await send(false);
  assert.deepEqual(await list("gateway"),[]);
  await post("sessions/recording",{on:true});
  await send(false);
  await send(true);
  await post("sessions/recording",{on:false});
  await send(false);
  const saved = await list("gateway");
  assert.equal(saved.length,2);
  const talks = await Promise.all(saved.map((s:{id:string})=>transcript("gateway",s.id)));
  const text = JSON.stringify(talks);
  assert.match(text,/plain reply/);
  assert.match(text,/stream \{\{API_KEY_/);
  assert.match(text,/\{\{EMAIL_/);
  assert.doesNotMatch(text,/omit-me|duplicate|example\.org|fictional/);
  assert.doesNotMatch(await readFile(join(data,"usage.jsonl"),"utf8"),/question|plain reply|example\.org/);
  const {id} = saved[0];
  assert.deepEqual((await post("sessions/delete",{agent:"gateway",ids:[id]})).deleted,[id]);
  const [deleted] = (await api("sessions/manage")).trash;
  await post("sessions/restore",{key:deleted.key});
  assert.equal((await transcript("gateway",id)).parts.length,2);
} finally {
  await engine.close();
  upstream.closeAllConnections();
  upstream.close();
  await rm(home, {recursive:true,force:true});
}
