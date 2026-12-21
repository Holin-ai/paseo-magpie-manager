import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,copyFile,symlink,rm} from "node:fs/promises";
import {join} from "node:path";
import {scanLocalSkills} from "../server/local-skills.ts";
import {localSkills} from "../shared/contracts.ts";

const temp=await mkdtemp("/tmp/next-local-skills-");
process.env.HOME=temp;
process.env.PATH=join(temp,"bin");
process.env.HTTPS_PROXY=process.env.HTTP_PROXY="http://127.0.0.1:1";
process.env.NO_PROXY="127.0.0.1,localhost";
const {managedEngine:engine}=await import("../server/engine.ts");
const {agentHome,runtime,root}=await import("../server/runtime.ts");
const cleanup=[];
async function fixture(path,name) {
  const dir=join(temp,path);
  await mkdir(dir,{recursive:true});
  const content=name ? '---\nname: "'+name+'"\ndescription: local sample\n---\nBODY_TEST\n' : "# local fixture\n";
  await writeFile(join(dir,"SKILL.md"),content);
  return dir;
}
try {
  assert.equal((await scanLocalSkills()).items.length,0);
  assert.throws(()=>localSkills.input.parse({path:"/"}));
  const dir=await fixture(".agents/skills/a","shared-example");
  await fixture(".claude/skills/other","shared-example");
  await symlink(dir,join(temp,".claude/skills/mirror"));
  await fixture(".codex/skills/.hidden","hidden-sample");
  await fixture(".claude/test-profile/skills/profile","profile");
  await fixture(".hermes/skills/tools/subgroup/test");
  await mkdir(join(temp,".pi/agent/skills/empty"),{recursive:true});
  await symlink(join(temp,"missing"),join(temp,".pi/agent/skills/broken"));
  const scan=localSkills.output.parse(await scanLocalSkills());
  assert.equal(scan.items.length,4);
  assert.equal(scan.items.filter(s=>s.name==="shared-example").length,2);
  assert.equal(scan.items.find(s=>s.path===dir).roots.length,2);
  assert.ok(scan.items.some(s=>s.name==="test"));
  assert.equal(scan.skipped,1);
  assert.ok(!JSON.stringify(scan).includes("BODY_TEST"));
  console.log("PASS empty scan, nested skills, linked folders, duplicate names, named profile, broken link, no body");
  await mkdir(root,{recursive:true});
  const {scanLocalResources}=await import("../server/local-resources.ts");
  const configs={
    ".claude.json":JSON.stringify({mcpServers:{"same-service":{command:"COMMAND_TEST"},"local-claude":{command:"COMMAND_TEST",args:["ARGS_TEST"],env:{DEMO:"ENV_TEST"}}}}),
    ".claude/settings.json":JSON.stringify({hooks:{PreToolUse:[{hooks:[{command:"HOOK_TEST"},{command:"HOOK_TEST"}]}]}}),
    ".claude/CLAUDE.md":"PROMPT_TEST", ".claude/agents/sample-helper.md":"AGENT_TEST",
    ".pi/agent/mcp.json":JSON.stringify({mcpServers:{"same-service":{url:"https://example.invalid/URL_TEST",enabled:false},"local-pi":{url:"https://example.invalid/URL_TEST",headers:{Authorization:"HEADER_TEST"},enabled:false}}}),
    ".pi/agent/AGENTS.md":"INSTRUCTION_TEST",
    ".codex/config.toml":'[mcp_servers."local-codex"]\ncommand="COMMAND_TEST"\n[mcp_servers."local-codex".env]\nPASSWORD="PASSWORD_TEST"\n',
    ".config/opencode/opencode.jsonc":'{//comment\n"mcp":{"local-opencode":{"type":"local","command":["COMMAND_TEST"]},},}',
    ".hermes/config.yaml":"mcp_servers:\n  local-hermes:\n    url: https://example.invalid/URL_TEST\n",
    ".gemini/settings.json":"{bad-json"
  };
  for (const [path,content] of Object.entries(configs)){
    await mkdir(join(temp,path,".."),{recursive:true});
    await writeFile(join(temp,path),content);
  }
  const resources=await scanLocalResources();
  assert.equal(resources.skipped,1);
  assert.equal(resources.items.filter(i=>i.kind==="servers").length,7);
  assert.equal(resources.items.find(i=>i.name==="local-pi").disabled,true);
  assert.equal(resources.items.find(i=>i.name==="PreToolUse").count,2);
  assert.ok(resources.items.some(i=>i.kind==="subagents"&&i.name==="sample-helper"));
  assert.equal(resources.items.filter(i=>i.kind==="instructions").length,2);
  assert.ok(!JSON.stringify(resources).includes("_TEST"));
  assert.ok(!JSON.stringify(resources).includes("example.invalid"));
  console.log("PASS MCP, hooks, instructions, subagents, JSONC, TOML, YAML, invalid files and metadata-only output");
  if(process.env.LOCAL_MOBILE){
    for(const n of [320,360,390,1280,...Array.from({length:15},(_,i)=>i)]){
      await fixture(".pi/agent/skills/sample-"+n,"sample-"+n);
    }
    for(const path of [process.env.PATH,agentHome,join(runtime,"data")]) await mkdir(path,{recursive:true});
    await symlink(process.execPath,join(process.env.PATH,"node"));
    await writeFile(join(runtime,"data/settings.json"),'{"noAutoUpdate":true,"port":8888}');
    const api=await engine.connect();
    const file=join(temp,".pi/agent/skills/sample-360/SKILL.md");
    const original=await readFile(file,"utf8");
    await (await import("./mobile.mjs")).testMobile(api,cleanup,false,true);
    assert.equal(await readFile(file,"utf8"),original);
  }
  for (const [path,content] of Object.entries(configs))assert.equal(await readFile(join(temp,path),"utf8"),content);
  console.log("PASS resource files unchanged");
} finally {
  for(const dispose of cleanup)await dispose();
  await engine.close();
  await rm(temp,{recursive:true,force:true});
}
