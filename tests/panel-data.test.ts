import assert from 'node:assert/strict';
const path = '../client/panel-data.ts';
const {normalizeState, skillAgents, libraryAgents, changeTargets, optionId, profilePreview, sessionAgents, carryTargets} = await import(path) as typeof import('../client/panel-data');

const state = normalizeState({
  agents:[{id:'pi',name:'pi',path:'',fields:[
    {key:'model',label:'Model',value:'',list:1},
    {key:'effort',label:'Thinking',value:'',list:2},
    {key:'protocol',label:'Protocol',value:'',options:[{value:'auto'}]},
    {key:'subagent',label:'Subagent',value:'',list:99},
  ]}],
  optionLists:[[1,3],[0]], options:[{value:'high'},{value:'magpie/sample/model',ref:'sample/model'}],
});
const fields = state.agents[0].fields;
const detected = ['pi','codex','claude','hermes','paseo'].map(id=>({id,name:id,path:''}));
assert.deepEqual(normalizeState({agents:detected}).agents.map(agent=>agent.id),['pi','codex','claude','hermes']);
const local = detected.map(agent=>({...agent,cliMissing:agent.id==='hermes',wired:agent.id!=='codex'}));
assert.deepEqual(normalizeState({agents:local}).agents.map(agent=>agent.id),['pi','codex','claude']);
const pluginAgents = normalizeState({agents:[
  {id:'gemini',name:'Gemini CLI',path:'',skills:'~/.gemini/skills',mcp:'~/.gemini/mcp.json'},
  {id:'opencode',name:'OpenCode',path:'',hook:false,subagent:true},
]});
assert.deepEqual(pluginAgents.agents.map(agent=>agent.name),['Gemini CLI','OpenCode']);
assert.equal(pluginAgents.agents[0].skills,'~/.gemini/skills');
assert.equal(pluginAgents.agents[1].subagent,true);
const installed = sessionAgents(normalizeState({agents:[...local].reverse()}).agents);
assert.deepEqual(installed.map(agent=>agent.id),['claude','codex','pi']);
assert.deepEqual(sessionAgents(installed.slice(1)).map(agent=>agent.id),['codex','pi']);
const targets = detected.map(agent=>({agent:agent.id,convert:true}));
assert.deepEqual(carryTargets('pi',targets,installed).map(target=>target.agent),['claude','codex']);
assert.deepEqual(carryTargets('pi',[{agent:'codex',command:' '},{agent:'claude',command:'resume'}],installed).map(target=>target.agent),['claude']);
assert.deepEqual(carryTargets('pi',targets,[]),[]);
const profiles = normalizeState({agents:local, profiles:[{name:'旧版'}, {
  name:'开发', inUse:true, library:{skills:2, servers:1, instructions:true},
  agents:detected.map(agent=>({id:agent.id,fields:[
    {key:'model',value:'demo/model',hidden:agent.id!=='codex'},
    {key:'effort',value:'high',hidden:agent.id!=='pi'},
    {key:'token',value:'private'},
  ]})),
}]});
assert.deepEqual(profilePreview(profiles.profiles[0],profiles.agents),[]);
assert.equal(profiles.profiles[1].inUse,true);
assert.deepEqual(profilePreview(profiles.profiles[1],profiles.agents),[
  {label:'pi',detail:'思考等级 high'},
  {label:'codex',detail:'demo/model'},
  {label:'资源库',detail:'2 个技能 · 1 个 MCP 服务 · 指令'},
]);
assert.deepEqual(profilePreview({name:'空',library:{}},[]),[{label:'资源库',detail:'未启用资源'}]);
assert.deepEqual(fields.map(field=>field.options.map(optionId)),[['sample/model'],['high'],['auto'],[]]);
assert.deepEqual(changeTargets(['pi','other'],['codex','unsupported'],['pi','codex']),['other','codex']);
assert.deepEqual(changeTargets(['pi','other'],[],['pi']),['other']);
console.log('Panel data tests passed');
export {};

const resources = [
  {id:"extra",name:"Other agent",skills:"some/path"},
  {id:"pi",name:"Pi",skills:"pi/path"},
  {id:"unsupported",name:"Unlisted"},
  {id:"paseo",name:"Paseo",skills:"other/path"},
];
assert.deepEqual(libraryAgents(resources).map(a=>a.id),["extra","pi","unsupported"]);
assert.deepEqual(skillAgents(resources).map(a=>a.id),["extra","pi"]);
assert.deepEqual(changeTargets(["remote","extra"],["pi"],["pi","extra"]),["remote","pi"]);
