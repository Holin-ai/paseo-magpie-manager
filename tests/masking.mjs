import assert from "node:assert/strict";
import {mkdtemp, mkdir, writeFile, copyFile, rm, symlink} from "node:fs/promises";
import {join} from "node:path";
import {createServer} from "node:http";
import {masking} from "../shared/contracts.ts";
import {createMasking} from "../server/masking.ts";

const temp=await mkdtemp("/tmp/next-masking-");
process.env.HOME=temp;
process.env.PATH=join(temp,"bin");
process.env.HTTPS_PROXY=process.env.HTTP_PROXY="http://127.0.0.1:1";
process.env.NO_PROXY="127.0.0.1,localhost";
const {managedEngine:engine}=await import("../server/engine.ts");
const {agentHome,runtime}=await import("../server/runtime.ts");
const cleanup=[];
const sent=[];
const upstream=createServer(async(req,res)=>{
  let raw="";
  for await(const part of req) raw+=part;
  const body=JSON.parse(raw||"{}");
  const content=body.messages?.at(-1).content;
  const text=typeof content==="string"?content:content?.[0]?.text;
  if(text)sent.push({text,raw});
  const message={id:"msg_mask",type:"message",role:"assistant",model:body.model,content:[],stop_reason:null,usage:{input_tokens:10,output_tokens:5}};
  if(!body.stream) {
    res.setHeader("Content-Type","application/json");
    return res.end(JSON.stringify({...message,content:[{type:"text",text}],stop_reason:"end_turn"}));
  }
  res.writeHead(200,{"Content-Type":"text/event-stream"});
  function event(type,data={}) {res.write("event: "+type+"\ndata: "+JSON.stringify({type,...data})+"\n\n")}
  event("message_start",{message});
  event("content_block_start",{index:0,content_block:{type:"text",text:""}});
  for(const part of text.match(/.{1,7}/gs))event("content_block_delta",{index:0,delta:{type:"text_delta",text:part}});
  event("content_block_stop",{index:0});
  event("message_delta",{delta:{stop_reason:"end_turn",stop_sequence:null},usage:message.usage});
  event("message_stop");res.end();
});
try {
  for(const dir of [process.env.PATH,agentHome,join(runtime,"data")])await mkdir(dir,{recursive:true});
  await symlink(process.execPath,join(process.env.PATH,"node"));
  await writeFile(join(runtime,"data/settings.json"),JSON.stringify({port:8888,noAutoUpdate:true,lang:"zh",theme:"dark",redactWords:["panel-test-word"]}));
  await new Promise((ok,fail)=>upstream.once("error",fail).listen(0,"127.0.0.1",ok));
  const api=await engine.connect();
  const handle=createMasking(()=>engine.connect());
  const call=input=>handle(masking.input.parse(input));
  const read=before=>call({action:"read",days:7,before});
  const set=(field,on)=>call({action:"set",field,on});
  const initial=await read();
  assert.equal(initial.settings.redact,false);
  assert.equal(initial.settings.redactPersonal,false);
  assert.equal(initial.settings.words,true);
  assert.ok(!JSON.stringify(initial).includes("panel-test-word"));
  const rules=[{kind:"DEMO",prefix:"demo_mask_"}];
  await call({action:"rules",previous:[],rules});
  await assert.rejects(call({action:"rules",previous:[],rules:[]}),/其他窗口/);
  await assert.rejects(call({action:"rules",previous:rules,rules:[{kind:"TEST",regex:"("}]}));
  await Promise.all([set("redact",true),set("redactPersonal",true)]);
  const saved=await api("settings");
  for(const key of ["noAutoUpdate","redact","redactPersonal"])assert.equal(saved[key],true,key);
  assert.deepEqual(saved.redactWords,["panel-test-word"]);
  assert.equal(saved.lang,"zh");
  assert.equal(saved.theme,"dark");
  assert.deepEqual(saved.redactRules,rules);
  assert.equal((await read()).settings.inactive,false);
  console.log("PASS independent switches, concurrent saves, unrelated settings, rule validation and stale write protection");
  const secrets=["sk-proj-Da7aPr3f1xQm9Wt4Ry2Lk8Vn","V7wDz49KtP3Q","demo_mask_Qz29HT3410","ghp_0123456789abcdefghijABCDEFGHIJ0123"];
  const personal=["test.user@kelvarn.io","13800138000"];
  const sample="OPENAI_API_KEY="+secrets[0]+"\npassword="+secrets[1]+"\n"+secrets[2]+"\ntoken="+secrets[3]+"\nemail: "+personal[0]+"\n手机: "+personal[1];
  const preview=(await call({action:"preview",text:sample})).preview;
  assert.equal(preview.hits.length,6);
  assert.equal(preview.off,false);
  for(const v of [...secrets,...personal])assert.ok(!preview.text.includes(v),v);
  assert.equal((await read()).records.length,0);
  const model="claude-sonnet-4-5";
  const provider={id:"local-qa",key:"test-only",name:"Local QA",baseAPI:"anthropic",anthropic:"http://127.0.0.1:"+upstream.address().port,new:true,models:[model]};
  await api("provider/save","POST",provider);
  async function send(stream) {
    const res=await fetch("http://127.0.0.1:8888/v1/messages",{method:"POST",
      headers:{"Content-Type":"application/json","x-api-key":"magpie","anthropic-version":"2023-06-01"},
      body:JSON.stringify({model:"local-qa/"+model,stream,max_tokens:200,messages:[{role:"user",content:sample}]})});
    const body=await res.text();
    assert.ok(res.ok,body.slice(0,300));
    const answer=stream ? body.split("\n").filter(l=>l.startsWith("data: {")).map(l=>JSON.parse(l.slice(6)).delta?.text||"").join("") : JSON.parse(body).content[0].text;
    assert.equal(answer,sample);
    return sent.at(-1);
  }
  for (const stream of [false,true]) {
    const req=await send(stream);
    for(const v of [...secrets,...personal])assert.ok(!req.raw.includes(v),v);
    assert.match(req.text,/\{\{EMAIL_/);
  }
  const result=await read();
  assert.equal(result.summary.n,12);
  assert.equal(result.records.length,2);
  assert.equal(result.summary.requests,2);
  assert.ok(result.summary.putBack>=12);
  for(const record of result.records) {
    assert.equal(typeof record.key,"string");
    assert.ok(record.values.length>=6);
    // The engine counts restore operations. Split stream processing may
    // count a placeholder twice. The exact answer is verified above.
    for(const value of record.values)assert.ok(record.back[value.p]>=1);
    assert.ok(!("snips" in record));
  }
  for(const v of [...secrets,...personal])assert.ok(!JSON.stringify(result).includes(v));
  assert.equal((await read(result.records[0].key)).records.length,1);
  await set("redactPersonal",false);
  const partial=await send(false);
  for(const v of personal)assert.ok(partial.raw.includes(v));
  for(const v of secrets)assert.ok(!partial.raw.includes(v));
  console.log("PASS real gateway, placeholder-only upstream, plain and split-stream restoration, summary, pagination, personal switch");
  await api("provider/save","POST",{...provider,new:false,unredacted:true});
  assert.deepEqual((await read()).settings.bypass,["Local QA"]);
  assert.equal((await send(false)).text,sample);
  await api("provider/save","POST",{...provider,new:false,unredacted:false});
  await set("redact",false);
  assert.equal((await send(false)).text,sample);
  await call({action:"rules",previous:rules,rules:[]});
  assert.deepEqual((await read()).settings.rules,[]);
  const current=await api("settings");
  await api("settings","POST",{...current,redactWords:[]});
  assert.ok((await call({action:"preview",text:sample})).preview.off);
  assert.equal((await read()).settings.redact,false);
  console.log("PASS unmasked provider exception, rule removal and disabled preview");
  if(process.env.MASK_MOBILE)await (await import("./mobile.mjs")).testMobile(api,cleanup,true);
} finally {
  for(const dispose of cleanup)await dispose();
  await engine.close();upstream.closeAllConnections();upstream.close();
  await rm(temp,{recursive:true,force:true});
}
