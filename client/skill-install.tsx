import {useRef,useState,useEffect} from 'react';
import {Modal,Pressable,ScrollView,Switch,Text,TextInput,View} from "./ui";
import {useRpc} from '@getpaseo/plugin/client';
import {LocalSkillPicker} from './local-skill-picker';
import {type Colors, flow} from './controls';
import {officialApi} from '../shared/contracts';
type Candidate={path:string;name:string;description?:string;have?:boolean;as?:string;links?:boolean};
type Probe={candidates:Candidate[];left?:{path:string;size:number}[]};
export function SkillInstall({colors:c,agents,act,installed,inline,agent}:{inline:boolean;agent:string;colors:Colors;installed:string[];agents:{id:string;name:string}[];act:(path:string,body:unknown)=>Promise<void>}){
 const rpc=useRpc(officialApi);const [mode,setMode]=useState<'local'|'manual'|null>(null);
 const local=mode==='local';

 const [source,setSource]=useState('');const [scanned,setScanned]=useState('');const [probe,setProbe]=useState<Probe|null>(null);const [paths,setPaths]=useState<string[]>([]);const [targets,setTargets]=useState<string[]>([]);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [review,setReview]=useState(false);const generation=useRef(0);const lock=useRef(false);
 useEffect(()=>()=>{generation.current++;},[]);
 const text={color:c.text,fontSize:14};const note={color:c.muted,fontSize:13,lineHeight:20};
 const button=(label:string,fn:()=>void)=><Pressable accessibilityRole="button" disabled={busy} onPress={fn} style={{padding:10,borderRadius:7,backgroundColor:c.pill,opacity:busy?.5:1}}><Text style={text}>{label}</Text></Pressable>;
 const close=()=>{if(lock.current)return;generation.current++;setMode(null);};
 const scan=async(src=source.trim(),preselect=false)=>{if(lock.current)return;if(!src){setError('填写 主机上的技能目录');return;}lock.current=true;setBusy(true);setError('');setProbe(null);setPaths([]);const g=++generation.current;try{const r=await rpc({path:'library/skills/probe',method:'POST',body:{source:src}});if(g!==generation.current)return;if(!r.ok)throw new Error(r.error??'来源扫描失败');const p=r.data as Probe;if(!Array.isArray(p.candidates))throw new Error('来源扫描缺少候选列表');setProbe(p);setScanned(src);
   if(preselect) setPaths(p.candidates.filter(v=>v.path===''&&!v.have&&!v.links).map(v=>v.path));}catch(e){if(g===generation.current)setError(String(e));}finally{lock.current=false;setBusy(false);}};
 const install=async()=>{if(lock.current||!paths.length||scanned!==source.trim())return;lock.current=true;setBusy(true);setError('');try{await act('library/skills/install',{source:scanned,paths,agents:targets});setMode(null);setProbe(null);setReview(false);}catch(e){setError(String(e));}finally{lock.current=false;setBusy(false);}};
 const start=(next:'local'|'manual')=>{
   setError(''); setProbe(null); setPaths([]); setTargets([]); setSource('');
   setReview(false);  setMode(next);
 };
 const choose=(path:string)=>{
   start('local'); setSource(path); void scan(path,true);
 };
 return <>
   <View style={flow}>
     {button('＋ 安装技能',()=>start('manual'))}
   </View>
   {inline && <LocalSkillPicker colors={c} installed={installed} agent={agent} disabled={busy} choose={choose}/>}
   <Modal visible={!!mode} transparent animationType="fade" onRequestClose={close}>
     <View style={{flex:1,padding:12,justifyContent:'center',backgroundColor:'rgba(0,0,0,.35)'}}>
       <View style={{backgroundColor:c.card,borderRadius:12,padding:16,gap:12,maxWidth:720,width:'100%',maxHeight:'92%',alignSelf:'center',borderColor:c.line,borderWidth:1}}>
         <View style={{flexDirection:'row',gap:10,alignItems:'center'}}>
           <Text style={{...text,flex:1,fontWeight:'600'}}>{local?'本地技能':'安装技能'}</Text>
           {button(local?'关闭扫描':'关闭安装',close)}
         </View>
         {mode && <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:12}}>
           {local && !review && <>
             {button('返回扫描结果',close)}
             <Text selectable style={note}>{source}</Text>
             {busy && <Text style={note}>正在处理技能…</Text>}
           </>}
           {review?<><Text selectable style={note}>来源：{scanned}</Text><Text style={note}>安装 {paths.length} 个技能，并分发到 {targets.length} 个 Agent；会写入服务器资源库与 Agent 配置。</Text>{paths.map(path=><Text key={path} style={text}>{probe?.candidates.find(v=>v.path===path)?.name??path}</Text>)}{button('确认安装技能',()=>void install())}{button('返回安装选择',()=>setReview(false))}</>:<>{!local && <><Text style={note}>请填写 Paseo 主机上的技能目录绝对路径。</Text><TextInput accessibilityLabel="技能来源" editable={!busy} autoCapitalize="none" value={source} onChangeText={v=>{setSource(v);setProbe(null);setPaths([]);}} style={{...text,padding:12,backgroundColor:c.pill,borderRadius:7}}/>{button('扫描技能来源',()=>void scan())}</>}
           {probe&&<><Text style={note}>找到 {probe.candidates.length} 个技能，已安装项目不可重复选择。</Text>{probe.candidates.map(v=><View key={v.path} style={{gap:6}}><View style={{flexDirection:'row',gap:10,alignItems:'center'}}><Text style={{...text,flex:1}}>{v.name}{v.have?' · 已安装':''}</Text><Switch accessibilityLabel={`安装候选 ${v.name}`} disabled={busy||v.have} value={paths.includes(v.path)} onValueChange={on=>setPaths(on?[...paths,v.path]:paths.filter(p=>p!==v.path))}/></View><Text style={note}>{v.description||v.path||'来源根目录'}{v.as?` · 库内名称 ${v.as}`:''}{v.links?' · 替换原目录来源，差异文件由官方接口备份':''}</Text></View>)}{probe.left?.map(v=><Text key={v.path} style={note}>已跳过超大技能：{v.path}（{Math.round(v.size/1048576)} MB）</Text>)}<Text style={note}>分发目标（留空仅安装到资源库）</Text>{agents.map(a=><View key={a.id} style={{flexDirection:'row',gap:10,alignItems:'center'}}><Text style={{...text,flex:1}}>{a.name}</Text><Switch accessibilityLabel={`安装分发到 ${a.name}`} disabled={busy} value={targets.includes(a.id)} onValueChange={on=>setTargets(on?[...targets,a.id]:targets.filter(id=>id!==a.id))}/></View>)}{button('检查安装操作',()=>{if(!paths.length){setError('至少选择一个未安装技能');return;}setError('');setReview(true);})}</>}</>}{!!error&&<Text accessibilityRole="alert" selectable style={{color:'#d54949'}}>{error}</Text>}</ScrollView>}
       </View>
     </View>
   </Modal>
 </>;
}
