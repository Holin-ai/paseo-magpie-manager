import { useState } from "react";
import type { LocalResources } from "../shared/contracts";
import { type Colors, flow, surface } from "./controls";
import { agentLabels } from "./panel-data";
import { Pressable, Text, TextInput, View } from "./ui";
import { useLanguage } from "./i18n";

const labels: Record<string,string> = {
  ...agentLabels, gemini:"Gemini CLI", opencode:"OpenCode", antigravity:"Antigravity",
  qwen:"Qwen Code", cursor:"Cursor", windsurf:"Windsurf", hermes:"Hermes", droid:"Droid", zed:"Zed",
};

export type LibraryServer = {name:string; search:string; controls:React.ReactNode};

export function LocalResourcesList({items,servers=[],colors:c,tab,loading,failed,skipped,refresh}:{
  servers?: LibraryServer[]; items:LocalResources["items"]; colors:Colors; tab:string;
  loading:boolean; failed:boolean; skipped:number; refresh:()=>void;
}) {
  const [q,setQuery]=useState("");
  const [limit,setLimit]=useState(12);
  const lang=useLanguage();
  const t=(zh:string,en:string)=>lang==="en"?en:zh;
  const titles:Record<string,string>={
    servers:t("本机 MCP","Local MCP"), instructions:t("本机指令文件","Local instruction files"),
    hooks:t("本机 Hooks","Local hooks"), subagents:t("本机子代理","Local subagents"),
  };
  const note={fontSize:12,color:c.muted,lineHeight:18};
  const title={fontSize:14,color:c.text,fontWeight:"600" as const};
  const agentName=(id:string)=>id==="shared"?t("共享","Shared"):labels[id]||id;
  const term=q.trim().toLowerCase();
  // Group after filtering by Agent, before search and pagination. Never
  // combine configuration values or change which copy an action operates on.
  type Row = {name:string; sources:typeof items; library?:LibraryServer};
  const groups=new Map<string,Row>();
  const group=(name:string)=>{
    const key=name.trim();
    let row=groups.get(key);
    if(!row){row={name:key,sources:[]};groups.set(key,row);}
    return row;
  };
  for(const server of servers) {
    const row=group(server.name);
    row.library ??= server;
  }
  const rows:Row[]=tab==="servers"?[]:items.map(item=>({name:item.name,sources:[item]}));
  if(tab==="servers"){
    for(const item of items) group(item.name).sources.push(item);
    rows.push(...groups.values());
  }
  const filtered=rows.filter(row=>!term || [row.name,row.library?.search,
    ...row.sources.flatMap(i=>[i.file,i.agent,agentName(i.agent),i.transport])].join(" ").toLowerCase().includes(term));
  const action=(name:string,press:()=>void)=><Pressable accessibilityRole="button" disabled={loading} onPress={press}
    style={{minHeight:38,justifyContent:"center",paddingHorizontal:10,borderRadius:8,backgroundColor:c.pill}}>
    <Text style={{fontSize:13,color:c.purple}}>{name}</Text>
  </Pressable>;
  return <View style={surface(c)}>
    <View style={flow}>
      <Text style={{...title,flex:1}}>{servers.length?"MCP":titles[tab]} · {rows.length}</Text>
      {action(loading?t("扫描中…","Scanning…"):t("重新扫描","Rescan"),refresh)}
    </View>
    {failed && <Text accessibilityRole="alert" style={{...note,color:c.red}}>{t("无法读取本机资源，请重新扫描。","Could not read local resources. Try scanning again.")}</Text>}
    {!!skipped && <Text style={note}>{t(`跳过 ${skipped} 个无法读取的资源文件或目录。`,`Skipped ${skipped} unreadable files or folders.`)}</Text>}
    {(tab==="servers" || rows.length>6 || !!q) && <TextInput value={q} accessibilityLabel={t("搜索本机资源","Search local resources")}
      placeholder={t("搜索名称、Agent 或路径","Search names, agents or paths")} placeholderTextColor={c.muted}
      onChangeText={v=>{setQuery(v);setLimit(12);}} autoCapitalize="none"
      style={{backgroundColor:c.pill,color:c.text,padding:10,borderRadius:8,fontSize:14}}/>}
    {!loading && !failed && !filtered.length && <Text style={note}>{t("未找到匹配的本机资源。","No matching local resources.")}</Text>}
    {filtered.slice(0,limit).map(({name,sources,library},i)=><View key={name+"-"+i}
      style={{borderTopWidth:1,borderColor:c.line,paddingTop:10,gap:6}}>
      <Text selectable style={title}>{name}{tab!=="servers"&&sources[0]?.count?" × "+sources[0].count:""}</Text>
      {sources.map((item,j)=><View key={item.file+j} style={{gap:2}}>
        <Text style={{...note,color:c.purple}}>{[agentName(item.agent),item.transport,item.disabled?t("已停用","Disabled"):""].filter(Boolean).join(" · ")}</Text>
        <Text selectable style={note}>{item.file}</Text>
      </View>)}
      {library?.controls}
    </View>)}
    {limit<filtered.length && action(t("加载更多","Load more"),()=>setLimit(n=>n+12))}
  </View>;
}
