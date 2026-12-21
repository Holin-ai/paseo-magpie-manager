import { useState } from 'react';
import { Pressable, Text, View } from "./ui";
import { copyText, Icon } from '@getpaseo/plugin/client/ui';
import { SessionConversation } from './session-conversation';
const copyIcon={svg:'<svg viewBox="0 0 16 16"><g fill="none" stroke="currentColor" stroke-width="1.4"><rect x="5" y="3" width="8" height="8" rx="1"/><path d="M10 12v2H2V6h2"/></g></svg>'};
export type Carry = { agent: string; command?: string; convert?: boolean };
type Model = { model?: string; input?: number; output?: number; cache_read?: number; cache_write?: number; cost?: number; priced?: boolean };
export type DetailSession = { agent: string; id: string; read_only?: boolean; start?: string; last?: string; cwd?: string; resume?: string; path?: string; files?: number; transcript?: boolean; models?: Model[] | null; carry?: Carry[] | null };
type Colors = { text: string; muted: string; pill: string; card: string; line: string; green: string };
type Props = { session: DetailSession; colors: Colors; post: (path: string, body: unknown) => Promise<unknown>; notify: (s: string) => void; fail: (s: string) => void };
export function SessionDetails({session:s,colors:c,post,notify,fail,onCarry}:Props&{onCarry:()=>void}){
 const [exporting,setExporting]=useState(false);
 const [talkOpen,setTalkOpen]=useState(true);
 const copy=async(value:string)=>{try{await copyText(value);notify('已复制到当前设备');}catch(e){fail(String(e));}};
 const stamp=(v?:string)=>v?new Date(v).toLocaleString():'';
 const num=(n?:number)=>new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n||0);
 const row=(label:string,value:string,canCopy=false)=><View key={label} style={{flexDirection:'row',gap:12,flexWrap:'wrap',alignItems:'center'}}><Text style={{color:c.muted,width:88}}>{label}</Text><Text selectable style={{color:c.text,flex:1,minWidth:140}}>{value}</Text>{canCopy&&<Pressable accessibilityRole="button" accessibilityLabel={`复制${label}`} onPress={()=>void copy(value)} style={{padding:8}}><Icon icon={copyIcon} size={15} color={c.muted}/></Pressable>}</View>;
 const exportMd=async()=>{setExporting(true);try{const r=await post(`sessions/export?agent=${encodeURIComponent(s.agent)}&id=${encodeURIComponent(s.id)}`,{}) as {path?:string};if(!r.path)throw new Error('导出接口未返回保存路径');notify(`Markdown 已保存到服务器：${r.path}`);}catch(e){fail(String(e));}finally{setExporting(false);}};
 return <View style={{padding:12,gap:12,backgroundColor:c.pill}}>
 {s.transcript&&<View style={{flexDirection:'row',gap:16,alignItems:'center',flexWrap:'wrap'}}>
   <Text style={{color:c.muted}}>会话内容</Text>
   <Pressable accessibilityRole="button" onPress={()=>setTalkOpen(v=>!v)}><Text style={{color:c.text}}>{talkOpen?'收起会话':'查看会话'}</Text></Pressable>
   {!s.read_only&&<Pressable accessibilityRole="button" disabled={exporting} onPress={()=>void exportMd()}><Text style={{color:c.text}}>{exporting?'导出中':'导出 Markdown'}</Text></Pressable>}
 </View>}
 {s.transcript&&talkOpen&&<SessionConversation agent={s.agent} id={s.id} colors={c}/>}
 {row('时间',`${stamp(s.start||s.last)} – ${stamp(s.last)}`)}{!!s.cwd&&row('文件夹',s.cwd)}{row('会话 ID',s.id,true)}{s.resume&&row('继续',s.resume,true)}
 {!!s.carry?.length && <Pressable accessibilityRole="button" onPress={onCarry} style={{paddingVertical:10}}><Text style={{color:c.text}}>换 Agent 继续  ›</Text></Pressable>}
 {s.models?.map((m,i)=><View key={`${m.model}:${i}`} style={{flexDirection:'row',gap:10,flexWrap:'wrap'}}><Text selectable style={{color:c.text,flex:1,minWidth:140,fontFamily:'monospace'}}>{m.model}</Text><Text style={{color:c.muted}}>输入 {num(m.input)} · 输出 {num(m.output)} · 缓存 {num((m.cache_read||0)+(m.cache_write||0))}</Text><Text style={{color:c.green}}>{m.priced?`≈$${(m.cost||0).toFixed(3)}`:'—'}</Text></View>)}
 {s.path&&row('文件',`${s.path}${s.files&&s.files>1?` +${s.files-1} 个文件`:''}`)}
 </View>;
}
