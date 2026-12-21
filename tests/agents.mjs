import assert from "node:assert/strict";
import {mkdtemp, mkdir, writeFile, readFile, copyFile, rm, symlink} from "node:fs/promises";
import {join} from "node:path";
import {createServer} from "node:http";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {setTimeout as wait} from "node:timers/promises";
const exec=promisify(execFile);
const temp=await mkdtemp('/tmp/next-agents-');
const bin=join(temp,"bin"), cwd=join(temp,"project");
const {CLAUDE_TEST_BIN, PI_TEST_BIN}=process.env;
process.env.HOME=temp;
process.env.PATH=bin;
process.env.HTTPS_PROXY=process.env.HTTP_PROXY='http://127.0.0.1:1';
process.env.NO_PROXY='127.0.0.1,localhost';
const {managedEngine:engine}=await import('../server/engine.ts');
const {agentHome,runtime,runtimeEnv}=await import('../server/runtime.ts');
const {normalizeState}=await import('../client/panel-data.ts');
const originals={},cleanup=[];
const agents=['claude','pi'];
const requests=[];
const model='claude-sonnet-4-5';
const mock=createServer(async(req,res)=>{
  let raw='';for await(const data of req)raw+=data;
  const body=raw?JSON.parse(raw):{};
  const json=data=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
  if(req.url.includes('/models'))return json({data:[{id:model,type:'model',object:'model'}]});
  if(req.url.includes('count_tokens'))return json({input_tokens:22});
  requests.push([req.url,body.model,!!body.stream]);
  if(req.url.startsWith('/offline')) {
    res.writeHead(503,{'Content-Type':'application/json'});
    return res.end(JSON.stringify({type:"error",error:{type:"overloaded_error",message:"overloaded"}}));
  }
  const usage={input_tokens:22,output_tokens:3},content={type:'text',text:'NEXT_OK'};
  const message={id:'msg_test123',type:'message',role:'assistant',content:[],model:body.model,stop_reason:null,stop_sequence:null,usage};
  if(!body.stream)return json({...message,content:[content],stop_reason:'end_turn'});
  res.writeHead(200,{'Content-Type':'text/event-stream','cache-control':'no-cache'});
  function event(type,data={}){res.write('event: '+type+'\ndata: '+JSON.stringify({type,...data})+'\n\n')}
  event('message_start',{message});
  event('content_block_start',{index:0,content_block:{type:'text',text:''}});
  event('content_block_delta',{index:0,delta:{type:'text_delta',text:content.text}});
  event('content_block_stop',{index:0});
  event('message_delta',{delta:{stop_reason:'end_turn',stop_sequence:null},usage});
  event('message_stop');res.end();
});
const homeFile=path=>join(agentHome,path);
const read=path=>readFile(homeFile(path),'utf8');
const json=async path=>JSON.parse(await read(path));
const put=async(path,text)=>{await mkdir(join(homeFile(path),'..'),{recursive:true});await writeFile(homeFile(path),text)};
const run=async(cmd,args)=>{
  const env={...runtimeEnv(),CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1',PI_SKIP_VERSION_CHECK:'1',PI_OFFLINE:'1',DISABLE_TELEMETRY:'1'};
  const proc=exec(join(bin,cmd),args,{cwd,env,timeout:22000,maxBuffer:4<<20});
  proc.child.stdin.end();
  return (await proc).stdout.trim();
};
try{
  for(const path of [bin,cwd,agentHome,join(runtime,'data')])await mkdir(path,{recursive:true});
  for(const cmd of ['sh','bash','env','git','uname','which','ps','cat','ls','pwd','date','mkdir','sed','head','grep','rg','tr','cut','dirname','readlink','realpath','id','sort','tail','wc','find','xargs','printf','sleep','true','false','whoami','hostname','stat','touch','ln','chmod','cp','mv','timeout','awk','paseo'])await symlink('/usr/bin/'+cmd,join(bin,cmd));
  await symlink(process.env.TEST_RTK||'rtk',join(bin,'rtk'));
  await symlink(CLAUDE_TEST_BIN||'claude',join(bin,'claude'));
  await symlink(process.env.TEST_BUN||"bun",join(bin,"bun"));
  await symlink(process.execPath, join(bin,"node"));
  await symlink(PI_TEST_BIN||'/usr/lib/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js',join(bin,'pi'));
  await writeFile(join(runtime,'data/settings.json'),'{"noAutoUpdate":true,"port":8888}');
  await put('.claude/settings.json','{"env":{"NEXT_FLAG":"before"}}');
  await put('.pi/agent/settings.json','{"quietStartup":true}');
  for(const agent of agents)console.log(agent,await run(agent,['--version']));
  await new Promise((ok,fail)=>mock.once('error',fail).listen(0,'127.0.0.1',ok));
  const url='http://127.0.0.1:'+mock.address().port;
  await put('.claude/skills/next-check/SKILL.md','---\nname: next-check\ndescription: test case\n---\nQA_ONLY\n');
  const api=await engine.connect();
  const post=(path,body={})=>api(path,'POST',body);
  const state=async()=>normalizeState(await api('state'));
  assert.deepEqual((await state()).agents.map(a=>a.id).sort(),agents);
  const provider={id:'local-qa',key:'test-only',name:'Local QA',baseAPI:'anthropic',anthropic:url,new:true,models:[model]};
  await post('provider/save',provider);
  for (const id of agents){
    await post('agents/connect/'+id);
    const a=(await state()).agents.find(a=>a.id===id);
    console.log(id,'effort',a.fields.find(f=>f.key==='effort').options.map(o=>o.value));
    assert.ok(a?.wired);
    const opt=a.fields.find(f=>f.key==='model')?.options.find(o=>JSON.stringify(o).includes('local-qa'));
    assert.ok(opt);
    await post('set',{agent:id,field:'model',value:opt.value});
  }
  assert.equal((await json('.claude/settings.json')).env.ANTHROPIC_BASE_URL,'http://127.0.0.1:8888');
  assert.equal((await json('.pi/agent/models.json')).providers['magpie-ts'].baseUrl,'http://127.0.0.1:8888/v1');
  await post('sessions/recording',{on:true});
  for(const id of agents){
    const count=requests.length;
    const args=id==='claude'?['--print','--tools','','--disable-slash-commands','--output-format','text']:['-p','--no-tools','--no-extensions','--no-skills','--no-prompt-templates'];
    const out=await run(id,[...args,'Please answer NEXT_'+id+'_TEST with one word.']);
    console.log(id,out.slice(0,130));
    assert.match(out,/NEXT_OK/);
    assert.ok(requests.slice(count).some(([,name,stream])=>name===model&&stream));
    await wait(400);
    const s=await api('sessions/manage?agent='+id);
    assert.equal(s.reads.found.find(a=>a.agent===id)?.on,true);
    assert.equal(s.reads.found.find(a=>a.agent===id)?.host,false);
    assert.ok(s.sessions.some(row=>row.cwd===cwd));
    await post('sessions/reads',{agents:{[id]:false}});
    assert.deepEqual((await api('sessions/manage?agent='+id)).sessions,[]);
    await post('sessions/reads',{agents:{[id]:true}});
    const own=await api('sessions/manage?agent='+id);
    const row=own.sessions.find(s=>!s.gateway&&s.cwd===cwd);
    if(!row)console.log(id,cwd,own.sessions.map(s=>[s.id,s.cwd]));
    assert.ok(row?.id&&row.resume&&row.transcript);
    originals[id]=row.id;
    const q='?agent='+id+'&id='+encodeURIComponent(row.id);
    const talk=await api('sessions/transcript'+q);
    assert.ok(talk.parts.some(p=>p.text?.includes('NEXT_OK')));
    assert.equal(talk.parts.filter(p=>p.role==='user').length,1);
    assert.ok(!talk.parts.some(p=>p.text?.includes('<system-reminder>')));
    assert.match(await api('sessions/markdown'+q),/NEXT_OK/);
    const exported=await post('sessions/export'+q);
    assert.match(await readFile(exported.path.replace(/^~/,agentHome),'utf8'),/NEXT_OK/);
    const hits=await api('sessions/search?agent='+id+'&q=NEXT_'+id+'_TEST');
    assert.ok(JSON.stringify(hits).includes(row.id));
    console.log("PASS",id,"consent, transcript, search and export");
  }
  await post('sessions/recording',{on:false});
  const records=(await api('sessions/manage?agent=gateway')).sessions;
  for(const id of agents){
    const row=records.find(s=>s.originAgent===id&&s.title.includes('NEXT_'+id+'_TEST'));
    assert.ok(row,'Missing gateway record for '+id);
    const talk=await api('sessions/transcript?agent=gateway&id='+row.id);
    assert.equal(talk.parts[1].text,'NEXT_OK');
    assert.ok(!talk.parts[0].text.includes('<system-reminder>'));
  }
  const readyAt=Date.now()+62000;
  for(const agent of agents){
    const blocked=await post("sessions/delete",{agent,ids:[originals[agent]]});
    assert.equal(blocked.refused[0]?.active,true);
    assert.deepEqual(blocked.deleted,[]);
  }
  console.log("PASS recent-session protection");
  const usage=await api("usage/requests?period=30d&limit=20");
  for(const id of agents)assert.ok(usage.rows.some(r=>r.agent===id&&r.provider===provider.id&&r.in===22&&r.out===3));
  await post("profile/save",{name:"Working"});
  await post("set",{agent:"pi",field:"effort",value:"high"});
  assert.equal((await json(".pi/agent/settings.json")).defaultThinkingLevel,"high");
  const profiles=async()=>JSON.parse(await readFile(join(runtime,"data/profiles.json"),"utf8"));
  const saved=(await profiles()).Working;
  await post("profile/rename",{name:"Working",to:"改名"});
  assert.deepEqual((await profiles())["改名"],saved);
  await post("profile/save",{name:"新版"});
  await post("profile/use",{name:"改名"});
  await post("profile/save",{name:"新版",overwrite:true});
  assert.deepEqual((await profiles())["新版"],saved);
  const active=await read(".pi/agent/settings.json");
  await post("profile/delete",{name:"新版"});
  assert.equal(await read(".pi/agent/settings.json"),active);
  await post("profile/rename",{name:"改名",to:"Working"});
  console.log("PASS rename kept snapshot, update saved changed settings and delete left Pi intact");
  await post("provider/save",{...provider,id:"second-qa",name:"Second QA",key:"test-backup",anthropic:url+"/offline"});
  await post("groups/save",{id:"qa-group",name:"QA Group",members:['second-qa/'+model,provider.id+'/'+model],routing:"order"});
  const group=(await api("groups")).groups.find(g=>g.id==="qa-group");
  console.log("group",group.ref);
  assert.equal(group.members.length,2);
  const route=await fetch('http://127.0.0.1:8888/v1/messages',{method:"POST",
    headers:{"Content-Type":"application/json","x-api-key":"magpie","anthropic-version":"2023-06-01"},
    body:JSON.stringify({model:group.ref,max_tokens:30,messages:[{role:"user",content:"test fallback"}]})});
  assert.match(await route.text(),/NEXT_OK/);
  assert.ok(requests.some(([path])=>path.startsWith('/offline')));
  console.log("PASS group failover after 503");
  const piRoute = await run('pi',['--no-session','--no-tools','--no-extensions','--no-skills',
    '--no-prompt-templates','--provider','magpie-ts','--model',group.ref,'-p','Reply NEXT_OK']);
  assert.match(piRoute,/NEXT_OK/);
  console.log("PASS Pi CLI selects a routing group and receives a reply");
  await post("groups/delete",{id:"qa-group"});
  await post("provider/delete",{id:"second-qa"});
  console.log("PASS provider, model, group, profiles, usage");
  const lib=()=>api("library");
  const l=await lib();
  assert.ok(l.foundSkills.some(s=>s.name==="next-check"));
  assert.ok(l.hookAgents.find(a=>a.id==="pi")?.no);
  assert.ok(!l.subagentAgents.some(a=>a.id==="pi"&&!a.no));
  await post("library/instructions/save",{texts:{default:"Test shared instruction."},agents});
  await post('library/skills/import',{name:'next-check'});
  await post('library/skills/agents',{name:'next-check',agents});
  console.log("skills",(await lib()).skills.map(s=>[s.name,s.agents]));
  await post('library/servers/save',{old:'',server:{name:'next-test',transport:'stdio',command:'true',args:[],agents}});
  console.log("servers",(await lib()).servers.map(s=>[s.name,s.agents]));
  await post("library/hooks/save",{old:"",hook:{name:"qa-hook",agents:["claude"],event:"turn-end",command:"true",timeout:10}});
  await post("library/subagents/save",{old:"",subagent:{name:"qa-sub",agents:["claude"],description:"QA only",prompt:"Local only"}});
  for(const path of [".pi/agent/AGENTS.md",".claude/CLAUDE.md"])assert.match(await read(path),/Test shared instruction/);
  for(const path of [".pi/agent/skills/next-check/SKILL.md",".claude/skills/next-check/SKILL.md"])assert.match(await read(path),/QA_ONLY/);
  for(const path of [".pi/agent/mcp.json",".claude.json"])assert.match(await read(path),/next-test/);
  assert.match(await read(".claude/agents/qa-sub.md"),/Local only/);
  assert.ok((await json(".claude/settings.json")).hooks.Stop);
  console.log("PASS synced files, Claude hooks and subagent");
  const {managePlugins}=await import("../server/plugins.ts");
  const spec=join(temp,"panel-check.json");
  await writeFile(spec,'{"servicePort":32123}');
  const added=await managePlugins({action:"add",spec});
  assert.ok(added.ok,added.error);
  const pluginList=await managePlugins({action:"list"});
  console.log("plugins",pluginList.items.map(p=>[p.name,p.enabled,p.loadError]));
  for(const on of [false,true]){
    const flipped=await managePlugins({action:"toggle",spec,on});
    assert.ok(flipped.ok);
    assert.equal(flipped.items.find(p=>p.spec===spec)?.enabled,on);
  }
  assert.equal((await managePlugins({action:"reload",spec})).ok,true);
  console.log("PASS local service descriptor toggle/reload");
  const keyList=await post("caller-keys/add-key",{name:"next-test-key"});
  const key=keyList.keys.find(k=>k.name==="next-test-key").id;
  for(const action of ["off-key","on-key","rotate-key","remove-key"])await post("caller-keys/"+action,{key});
  assert.ok(!(await api("caller-keys")).keys.some(k=>k.id===key));
  console.log("PASS test caller key lifecycle");
  // Local copies are read-only. The editable library row uses its own command.
  await mkdir(join(temp,".pi/agent"),{recursive:true});
  await writeFile(join(temp,".pi/agent/mcp.json"),JSON.stringify({mcpServers:{"next-test":{command:"local-only"}}}));
  await writeFile(join(temp,".claude.json"),JSON.stringify({mcpServers:{"next-test":{url:"https://example.invalid"}}}));
  if(process.env.MOBILE_TEST)await (await import("./mobile.mjs")).testMobile(api,cleanup);
  const removed=await managePlugins({action:"remove",spec});
  assert.ok(removed.ok&&!removed.items.some(p=>p.spec===spec));
  for(const [kind,name] of [["servers","next-test"],["hooks","qa-hook"],["subagents","qa-sub"],["skills","next-check"]]){
    await post("library/"+kind+"/agents",{name,agents:[]});
    await post("library/"+kind+"/remove",{name});
    assert.ok(!(await lib())[kind]?.some(x=>x.name===name));
  }
  await post("library/instructions/save",{agents:[]});
  const icon=await api("icons/builtin-rtk.png");
  assert.equal(icon.mime,"image/png");
  assert.match(icon.uri,/^data:image\/png;base64,iVBOR/);
  // Only discovery needs a Codex executable. RTK manages the isolated hooks itself.
  await symlink("/usr/bin/true",join(bin,"codex"));
  const originalToml='model = "fixture-original"\n';
  await put(".codex/config.toml",originalToml);
  await put(".codex/AGENTS.md","Keep fixture instructions.\n");
  const rtk=await api("library/rtk");
  assert.match(rtk.version,/^\d+\.\d+/);
  assert.equal(rtk.agents.find(a=>a.id==="codex").noHook,false);
  console.log("rtk",rtk.version,rtk.agents?.filter(a=>agents.includes(a.id)));
  for(const agent of [...agents,"codex"]){
    for(const on of [true,false]){
      await post("library/rtk",{agent,on});
      assert.equal((await api("library/rtk")).agents.find(a=>a.id===agent).on,on);
      if(agent==="codex"){
        const hooks=await read(".codex/hooks.json").catch(e=>{if(e.code==="ENOENT")return "";throw e});
        assert.equal(hooks.includes("rtk hook codex"),on);
        assert.equal(await read(".codex/config.toml"),originalToml);
        assert.match(await read(".codex/AGENTS.md"),/Keep fixture instructions/);
      }
    }
  }
  console.log("PASS RTK icon, version, Claude, Pi, Codex hooks and configuration preservation");
  if(Date.now()<readyAt) await wait(readyAt-Date.now());
  for(const agent of agents) {
    const id=originals[agent],to=agents.find(x=>x!==agent);
    const transfer=await post("sessions/carry",{agent,id,to,open:false});
    assert.ok(transfer.command);
    const rows=async()=> (await api("sessions/manage?agent="+agent)).sessions||[];
    const del=await post('sessions/delete',{agent,ids:[id]});
    console.log("delete",agent,del);
    assert.ok(del.deleted.includes(id));
    const trash=(await api("sessions/manage")).trash.find(t=>t.id===id);
    assert.ok(trash.key);
    await post("sessions/restore",{key:trash.key});
    assert.ok((await rows()).some(s=>s.id===id));
    console.log("PASS",agent,"carry, delete and restore");
  }
  const move={from:cwd,to:cwd+'-moved'};
  const preview=await post('sessions/relocate-claude',move);
  assert.equal(preview.sessions,1);
  await assert.rejects(post('sessions/relocate-claude',{...move,token:'unknown'}));
  const migrated=await post('sessions/relocate-claude',{...move,token:preview.token});
  assert.ok(migrated.backup);
  assert.ok((await api('sessions/manage?agent=claude')).sessions.some(s=>s.cwd===move.to));
  console.log('PASS Claude private project preview, backup and migration');
  const discarded=await post('sessions/delete',{agent:'pi',ids:[originals.pi]});
  assert.ok(discarded.deleted.includes(originals.pi));
  const keyToPurge=(await api("sessions/manage")).trash.find(t=>t.id===originals.pi).key;
  assert.deepEqual((await post("sessions/purge",{keys:[keyToPurge]})).purged,[keyToPurge]);
  await assert.rejects(post("sessions/purge",{keys:["no-such-item"]}));
  console.log("PASS purge and refusal reporting");
  for(const agent of agents){
    await post("agents/disconnect/"+agent);
    assert.ok(!(await state()).agents.find(a=>a.id===agent).wired);
  }
  assert.equal((await json(".claude/settings.json")).env.NEXT_FLAG,"before");
  assert.equal((await json(".pi/agent/settings.json")).quietStartup,true);
  console.log("PASS disconnect and preserve unrelated settings");
}finally{
 console.log('upstream',requests.slice(-8));
 for(const fn of cleanup)await fn();
 await engine.close();mock.closeAllConnections();mock.close();
 await rm(temp,{recursive:true,force:true});
}
