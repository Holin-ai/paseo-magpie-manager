import { useEffect, useState } from "react";
import { useQuery } from '@tanstack/react-query';
import { LocalResourcesList } from './local-resources';
import { pluginId } from '../shared/plugin-identity';
import { officialApi, localResources } from '../shared/contracts';
import { RTKPage } from './rtk-page';
import { ProviderIcon } from './provider-icon';
import { LibraryResources } from "./library-resources";
import { Modal, Pressable, ScrollView, Switch, Text, TextInput, View } from "./ui";
type Agent = { id: string; name: string; skills?: string };
type Server = { name: string; transport: string; command?: string; args?: string[]; env?: Record<string,string>; url?: string; headers?: Record<string,string>; agents: string[]; [key:string]: unknown };
type Instructions = { shared: string; sets: { id:string; name:string; text:string; active?:boolean }[]; agents: {agent:string; name:string; on:boolean; extra:string; icon?:string; path?:string; own?:number}[] };
type Data = { agents: Agent[]; servers:Server[]; foundServers?:{server:Server}[]; instructions:Instructions; skills?: {name:string; agents?:string[]}[]; hooks?: {name:string}[]; subagents?: {name:string}[] };
import { Tabs, flow, type Colors } from './controls';
import { type SkillControls, type Item } from './skills-list';
import { changeTargets, libraryAgents, skillAgents, agentLabels } from './panel-data';
import { McpArguments } from './mcp-arguments';
import { useRpc } from '@getpaseo/plugin/client';

export function LibraryPage({ data, colors:c, compact, initialAgent, ...controls }: SkillControls & {
  data:unknown; colors:Colors; compact:boolean; initialAgent:string;
}) {
 const [localData,setLocalData]=useState<unknown>(data);
 useEffect(()=>setLocalData(data),[data]);
 const rpc=useRpc(officialApi);
 const scan=useRpc(localResources);
 const local=useQuery({queryKey:[pluginId,"local-resources"],queryFn:()=>scan({}),retry:false,
   refetchOnMount:"always",refetchOnWindowFocus:false,gcTime:0});
 const post=async(path:string,body:unknown)=>{
   const response=await rpc({path,method:'POST',body});
   if(!response.ok)throw new Error(response.error||'资源保存失败');
   const out=response.data as {problems?:unknown[];gone?:unknown[];result?:{problems?:unknown[];gone?:unknown[]}};
   const issues=out?.result?.problems??out?.problems;
   if(issues?.length)throw new Error(`分发异常：${JSON.stringify(issues)}`);
   if((out?.result?.gone??out?.gone)?.length)throw new Error('来源已移除此技能，未更新');
 };
 const readLibrary=async()=>{
   const latest=await rpc({path:'library',method:'GET'});
   if(!latest.ok)throw new Error(latest.error||'刷新失败');
   setLocalData(latest.data);
   return latest.data as Data;
 };
 const act=async(path:string,body:unknown)=>{await post(path,body);await readLibrary();};
 const apply=async(changes:Map<string,string[]>)=>{
   const fresh=await readLibrary();
   const items=new Map((fresh.skills??[]).map(item=>[item.name,item]));
   const pending=new Map(changes);
   const allowed=skillAgents(fresh.agents).map(a=>a.id);
   try {
     for(const [name,targets] of changes){
       const item=items.get(name);
       if(!item)throw new Error(`技能已不在库中：${name}`);
       const agents=changeTargets(item.agents??[],targets,allowed);
       await post('library/skills/agents',{name,agents});
       pending.delete(name);
     }
   } finally {
     controls.setStaged(pending);
     await readLibrary();
   }
 };
 const [agent,setAgent]=useState(initialAgent);
 const [more,setMore]=useState(false);
 const [instructionTab,setInstructionTab]=useState('shared');
 const sections=[['skills','Skills'],['servers','MCP'],['instructions','指令'],['subagents','子代理'],['hooks','Hooks'],['rtk','RTK']];
 const d=localData as Data;
 const [tab,setTab]=useState('skills');const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const localItems=(local.data?.items??[]).filter(item=>item.kind===tab && (!agent||item.agent===agent));
 const localTab=["servers","instructions","hooks","subagents"].includes(tab);
 const [editInstructions,setEditInstructions]=useState(false);const [shared,setShared]=useState('');const [targets,setTargets]=useState<string[]>([]);const [extras,setExtras]=useState<Record<string,string>>({});const [setId,setSetId]=useState('');
 const [server,setServer]=useState<Server|null>(null);const [old,setOld]=useState('');const [args,setArgs]=useState('[]');const [env,setEnv]=useState('{}');const [headers,setHeaders]=useState('{}');
 const [review,setReview]=useState<{path:string;body:unknown;label:string;done:()=>void}|null>(null);
 const text={color:c.text,fontSize:14};const note={color:c.muted,fontSize:13,lineHeight:20};const card={backgroundColor:c.card,borderRadius:12,borderWidth:1,borderColor:c.line,padding:16,gap:12};const input={...text,backgroundColor:c.pill,borderRadius:7,padding:12};
 const button=(title:string,fn:()=>void)=><Pressable accessibilityRole="button" disabled={busy} onPress={fn} style={{padding:10,borderRadius:7,backgroundColor:c.pill,opacity:busy?.5:1}}><Text style={text}>{title}</Text></Pressable>;
 const choose=(ids:string[],change:(v:string[])=>void,agents:Agent[])=>agents.map(a=><View key={a.id} style={{flexDirection:'row',alignItems:'center',gap:10}}><Text style={{...text,flex:1}}>{a.name}</Text><Switch accessibilityLabel={`分发到 ${a.name}`} disabled={busy} value={ids.includes(a.id)} onValueChange={on=>change(on?[...ids,a.id]:ids.filter(id=>id!==a.id))}/></View>);
 const openInstructions=(target='shared')=>{setInstructionTab(target);const active=d.instructions.sets?.find(s=>s.active)??d.instructions.sets?.[0];setSetId(active?.id??'default');setShared(active?.text??d.instructions.shared??'');setTargets(d.instructions.agents.filter(a=>a.on).map(a=>a.agent));setExtras(Object.fromEntries(d.instructions.agents.map(a=>[a.agent,a.extra??''])));setError('');setEditInstructions(true);};
 const openServer=(s?:Server)=>{setOld(s?.name??'');setServer(s?{...s,agents:[...(s.agents??[])]}:{name:'',transport:'stdio',agents:[]});setArgs(JSON.stringify(s?.args??[],null,2));setEnv(JSON.stringify(s?.env??{},null,2));setHeaders(JSON.stringify(s?.headers??{},null,2));setError('');};
 const saveServer=()=>{if(!server)return;try{if(!server.name.trim())throw new Error('名称为必填项');const parsedArgs=JSON.parse(args),parsedEnv=JSON.parse(env),parsedHeaders=JSON.parse(headers);if(!Array.isArray(parsedArgs)||parsedArgs.some(v=>typeof v!=='string'))throw new Error('参数必须为字符串 JSON 数组');for(const value of [parsedEnv,parsedHeaders])if(!value||Array.isArray(value)||typeof value!=='object'||Object.values(value).some(v=>typeof v!=='string'))throw new Error('环境变量与 Headers 必须为字符串值 JSON 对象');if(server.transport==='stdio'&&!server.command?.trim())throw new Error('stdio 服务需要命令');if(server.transport!=='stdio'){const u=new URL(server.url??'');if(!['http:','https:'].includes(u.protocol))throw new Error('URL 需使用 HTTP 或 HTTPS');}const value={...server,name:server.name.trim(),args:server.transport==='stdio'?parsedArgs:[],env:server.transport==='stdio'?parsedEnv:{},headers:server.transport==='stdio'?{}:parsedHeaders,command:server.transport==='stdio'?server.command:'',url:server.transport==='stdio'?'':server.url};setReview({path:'library/servers/save',body:{old,server:value},label:`保存 MCP 服务「${server.name}」，分发到 ${server.agents.length} 个 Agent`,done:()=>setServer(null)});}catch(e){setError(String(e));}};
 const modal=(visible:boolean,title:string,close:()=>void,children:React.ReactNode)=>visible&&<Modal visible={visible} transparent animationType="fade" onRequestClose={()=>{if(!busy)close();}}><View style={{flex:1,padding:12,justifyContent:'center',backgroundColor:'rgba(0,0,0,.35)'}}><View style={{...card,maxHeight:'92%',width:'100%',maxWidth:720,alignSelf:'center'}}><View style={{flexDirection:'row',alignItems:'center',gap:12}}><Text style={{...text,flex:1,fontWeight:'600'}}>{title}</Text>{button('关闭',close)}</View><ScrollView contentContainerStyle={{gap:12}}>{children}{!!error&&<Text accessibilityRole="alert" selectable style={{color:'#d54949'}}>{error}</Text>}</ScrollView></View></View></Modal>;
 const matches=(item:Item)=>!agent||item.agents?.includes(agent);
 const servers=(d.servers??[]).filter(matches);
 const foundServers=(d.foundServers??[]).filter(item=>matches(item.server));
 const serverRows=tab!=="servers"?[]:[
   ...servers.map(s=>({name:s.name,search:[s.transport,...s.agents??[]].join(" "),controls:<>
     <Text style={note}>Magpie TS · {s.transport} · {s.agents?.join("、")||"未分发"}</Text>
     <View style={flow}>
       {button("编辑与分发",()=>openServer(s))}
       {button("移除",()=>{setError("");setReview({path:"library/servers/remove",body:{name:s.name},label:`从资源库及已分发 Agent 中移除「${s.name}」`,done:()=>{}});})}
     </View>
   </>})),
   ...foundServers.map(({server:s})=>({name:s.name,search:[s.transport,...s.agents??[]].join(" "),controls:<>
     <Text style={note}>Magpie TS Agent · {s.agents?.join("、")||s.transport}</Text>
     {button("导入",()=>{setBusy(true);setError("");void act("library/servers/import",{name:s.name}).catch(e=>setError(String(e))).finally(()=>setBusy(false));})}
   </>})),
 ];
 const select=(id:string)=>{if(id==='more'){setMore(!more);return;}setTab(id);setMore(false);setError('');};
 return <View style={{gap:12}}>
   <Tabs colors={c} active={tab} select={select} items={compact?[...sections.slice(0,3),['more',more?'收起':'更多 ⌄']]:sections}/>
   {compact&&(more||sections.slice(3).some(([id])=>id===tab))&&<Tabs colors={c} active={tab} select={select} items={sections.slice(3)}/>}
   {tab!=='rtk' && <Tabs colors={c} active={agent} select={setAgent} items={[["","全部"],...libraryAgents(d.agents).map(a=>[a.id,a.name||agentLabels[a.id]||a.id])]}/>}
 {tab==='servers'&&button('＋ 添加 MCP 服务器',()=>openServer())}
 {localTab && <LocalResourcesList servers={serverRows} key={`local:${tab}:${agent}`} tab={tab} colors={c} items={localItems}
   failed={local.isError} skipped={local.data?.skipped??0} loading={local.isFetching} refresh={()=>void local.refetch()}/>}
 {tab==='rtk'&&<RTKPage colors={c}/>}
 {tab==='instructions'&&<><Text style={note}>只需写一次：下方开启的 Agent 会在每次对话前从各自的指令文件中读取。</Text><View style={{...card,padding:0,gap:0,overflow:'hidden'}}><Text style={{...text,fontSize:18,fontWeight:'600',padding:18}}>共享指令</Text>{d.instructions.sets.map(s=><Pressable key={s.id} onPress={()=>{openInstructions();setSetId(s.id);setShared(s.text);}} style={{padding:18,borderTopWidth:1,borderColor:c.line,flexDirection:'row',alignItems:'center',gap:14}}><Text style={text}>{s.active?'◉':'○'}</Text><View style={{flex:1}}><Text style={{...text,fontWeight:'600'}}>{s.name||'默认'}</Text><Text numberOfLines={1} style={note}>{s.text||'空'}</Text></View>{s.active&&<Text style={note}>使用中</Text>}<Text style={note}>›</Text></Pressable>)}{button('＋ 新建一套',()=>{openInstructions();setSetId(`set-${Date.now()}`);setShared('');})}</View><Text style={note}>AGENT　它们读「{d.instructions.sets.find(s=>s.active)?.name||'默认'}」 · Magpie TS 只写两行标记之间的部分</Text><View style={{...card,padding:0,gap:0,overflow:'hidden'}}>{d.instructions.agents.filter(entry=>!agent||entry.agent===agent).map((a,i)=><View key={a.agent} style={{flexDirection:'row',alignItems:'center',padding:12,gap:8,minHeight:70,borderTopWidth:i?1:0,borderColor:c.line}}><ProviderIcon icon={a.icon} name={a.name} size={28} color={c.text}/><Pressable style={{flex:1}} onPress={()=>openInstructions(a.agent)}><Text style={{...text,fontWeight:'600'}}>{a.name}</Text><Text style={note}>{a.path}</Text></Pressable>{!compact&&!!a.own&&<Text style={note}>{a.own} 行自有内容</Text>}<Switch accessibilityLabel={`共享指令 ${a.name}`} disabled={busy} value={a.on} onValueChange={on=>{setBusy(true);setError('');void act('library/instructions/save',{agents:d.instructions.agents.filter(v=>v.agent===a.agent?on:v.on).map(v=>v.agent)}).catch(e=>setError(String(e))).finally(()=>setBusy(false));}}/><Text style={note}>›</Text></View>)}</View></>}
 {!!error&&!editInstructions&&!server&&!review&&<Text accessibilityRole="alert" style={{color:'#d54949'}}>{error}</Text>}
 {['skills','hooks','subagents'].includes(tab)&&<LibraryResources key={`library:${tab}`} tab={tab} data={localData} colors={c} act={act} apply={apply} agent={agent} controls={controls}/>}
 {modal(editInstructions&&!review,'指令编辑与分发',()=>setEditInstructions(false),<><Tabs colors={c} active={instructionTab} select={setInstructionTab} items={[["shared","共享"],...d.instructions.agents.map(item=>[item.agent,item.name])]}/>
 {instructionTab==='shared'&&<><TextInput accessibilityLabel="共享指令文本" multiline style={{...input,minHeight:180,textAlignVertical:'top'}} value={shared} onChangeText={setShared}/><Text style={note}>分发目标</Text>{choose(targets,setTargets,d.instructions.agents.map(a=>({id:a.agent,name:a.name})))}</>}{d.instructions.agents.filter(entry=>entry.agent===instructionTab).map(a=><View key={a.agent} style={{gap:6}}><Text style={note}>{a.name} 专属追加</Text><TextInput accessibilityLabel={`${a.name} 专属指令`} multiline value={extras[a.agent]??''} onChangeText={value=>setExtras({...extras,[a.agent]:value})} style={{...input,minHeight:90,textAlignVertical:'top'}}/></View>)}{button('保存与分发',()=>setReview({path:'library/instructions/save',body:{...(d.instructions.sets.some(s=>s.id===setId)?{}:{create:{id:setId,name:'新指令'}}),texts:{[setId]:shared},agents:targets,extra:extras},label:`保存指令方案并同步到 ${targets.length} 个 Agent；取消选择的 Agent 将撤下此前分发的共享指令`,done:()=>setEditInstructions(false)}))}</>)}
 {modal(!!server&&!review,old?'编辑 MCP 服务器':'添加 MCP 服务器',()=>setServer(null),server&&<><Text style={note}>名称</Text><TextInput accessibilityLabel="MCP 名称" value={server.name} onChangeText={name=>setServer({...server,name})} style={input}/><View style={{flexDirection:'row',gap:8}}>{['stdio','http','sse'].map(t=><View key={t}>{button(`${server.transport===t?'● ':''}${t}`,()=>setServer({...server,transport:t}))}</View>)}</View>{server.transport==='stdio'?<><Text style={note}>命令（仅保存，不在此执行）</Text><TextInput accessibilityLabel="MCP 命令" value={server.command??''} onChangeText={command=>setServer({...server,command})} autoCapitalize="none" style={input}/><McpArguments colors={c} value={args} change={setArgs}/><Text style={note}>环境变量 JSON 对象</Text><TextInput accessibilityLabel="MCP 环境变量" value={env} onChangeText={setEnv} multiline autoCapitalize="none" style={input}/></>:<><Text style={note}>URL</Text><TextInput accessibilityLabel="MCP URL" value={server.url??''} onChangeText={url=>setServer({...server,url})} autoCapitalize="none" style={input}/><Text style={note}>Headers JSON 对象</Text><TextInput accessibilityLabel="MCP Headers" value={headers} onChangeText={setHeaders} multiline autoCapitalize="none" style={input}/></>}<Text style={note}>分发到 Agent</Text>{choose(server.agents,agents=>setServer({...server,agents}),d.agents.filter(item=>!!(item as Agent & {mcp?:string}).mcp||server.agents.includes(item.id)))}{button('保存 MCP 服务器',saveServer)}</>)}
 {modal(!!review,'确认配置变更',()=>setReview(null),<><Text style={text}>{review?.label}</Text><Text style={note}>此操作会写入服务器上的资源库及选定 Agent 配置。</Text>{button(busy?'正在保存…':'确认保存并分发',()=>{if(!review)return;const pending=review;setBusy(true);setError('');void act(pending.path,pending.body).then(()=>{pending.done();setReview(null);}).catch(e=>setError(String(e))).finally(()=>setBusy(false));})}</>)}
 </View>;
}
