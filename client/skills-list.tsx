import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from "./ui";
import { flow, surface, Tabs, type Colors } from './controls';
import { agentLabels, changeTargets, skillAgents } from './panel-data';
import { SkillInstall } from './skill-install';

export type Item = { name:string; agents?:string[]; [key:string]:unknown };
export type SkillControls = {
  favorites:string[]; favorite:(name:string)=>void;
  staged:Map<string,string[]>; setStaged:(next:Map<string,string[]>)=>void;
  lock:(busy:boolean)=>void;
};
type Props = SkillControls & {
  data:unknown; colors:Colors; agent:string;
  act:(path:string,body:unknown)=>Promise<void>;
  apply:(changes:Map<string,string[]>)=>Promise<void>;
  open:(item:Item)=>void; remove:(item:Item,local:boolean)=>void; update:(item:Item)=>void;
};
const pageSize = 30;
export function SkillsList({data,colors,agent,act,apply,open,remove,update,favorites,favorite,staged,setStaged,lock}:Props) {
  const library = data as {skills?:Item[];foundSkills?:Item[];agents:{id:string;name:string;skills?:string}[]};
  const managed = library.skills??[];
  const found = library.foundSkills??[];
  const [source,setSource] = useState('host');
  const [query,setQuery] = useState('');
  const [onlyStars,setOnlyStars] = useState(false);
  const [page,setPage] = useState(0);
  const [busy,setBusy] = useState(false);
  const [review,setReview] = useState('');
  const [error,setError] = useState('');
  const local = source==='local';
  const agents = skillAgents(library.agents);
  const names = new Map(library.agents.map(agent => [agent.id, agent.name]));
  const displayAgent = (id:string) => names.get(id) || agentLabels[id] || id;
  const allowed = agents.map(item=>item.id);
  const term = query.trim().toLowerCase();
  const stars = new Set(favorites);
  const filter = (item:Item)=>(!agent||item.agents?.includes(agent)) && (!onlyStars||stars.has(item.name)) &&
    (!term||`${item.name} ${item.description??''}`.toLowerCase().includes(term));
  const publicItems = managed.filter(filter);
  const localItems = found.filter(filter);
  const items = local?localItems:publicItems;
  const pages = Math.max(1,Math.ceil(items.length/pageSize));
  const current = Math.min(page,pages-1);
  const visible = items.slice(current*pageSize,(current+1)*pageSize);
  useEffect(()=>{if (local && !found.length) setSource('library');},[local,found.length]);
  useEffect(()=>{setPage(0);setReview('');},[agent,query,onlyStars,source]);
  const note = {color:colors.muted,fontSize:12,lineHeight:18};
  const button = (label:string,onPress:()=>void,active=false)=><Pressable accessibilityRole="button" disabled={busy} onPress={onPress}
    style={{paddingHorizontal:10,minHeight:37,justifyContent:'center',borderRadius:8,backgroundColor:active?colors.purple+'20':colors.pill}}>
    <Text style={{fontSize:13,color:active?colors.purple:colors.text,fontWeight:active?'600':'400'}}>{label}</Text></Pressable>;
  const toggle = (item:Item,id:string)=>{
    const original = item.agents??[];
    const selected = staged.get(item.name)??original;
    const targets = changeTargets(original,selected.includes(id)?selected.filter(target=>target!==id):[...selected,id],allowed);
    const next = new Map(staged);
    if (allowed.every(target=>targets.includes(target)===original.includes(target))) next.delete(item.name);
    else next.set(item.name,targets);
    setStaged(next);setReview('');
  };
  const run = async (task:()=>Promise<void>)=>{
    if (busy) return;
    setBusy(true);lock(true);setError('');
    try {await task();setReview('');} catch (error) {setError(String(error));setReview('');}
    finally {setBusy(false);lock(false);}
  };
  const pager = pages>1 && <View style={{...flow,justifyContent:'space-between'}}>
    {current>0?button('上一页',()=>setPage(current-1)):<View/>}
    <Text style={note}>第 {current+1} / {pages} 页</Text>
    {current+1<pages?button('下一页',()=>setPage(current+1)):<View/>}
  </View>;
  return <View style={{gap:12}}>
    <Tabs colors={colors} items={[["host","本机技能"],["library",`技能库 ${publicItems.length}`],...(found.length?[["local",`待导入 ${localItems.length}`]]:[])]}
      active={source} select={setSource} disabled={busy}/>
    <SkillInstall inline={source==='host'} agent={agent} installed={managed.map(item=>item.name)} colors={colors} agents={agents} act={act}/>
    {source!=='host' && <>
    <View style={flow}><TextInput accessibilityLabel="搜索技能" placeholder="搜索名称、描述" placeholderTextColor={colors.muted} value={query} onChangeText={setQuery}
      style={{flex:1,minWidth:110,padding:11,borderRadius:9,backgroundColor:colors.card,color:colors.text}}/>
      {button(onlyStars?'★ 已收藏':'☆ 收藏',()=>setOnlyStars(!onlyStars),onlyStars)}</View>

    {!!staged.size && <View style={surface(colors)}>
      <View style={flow}><Text style={{...note,flexGrow:1}}>待分发 · {staged.size} 项</Text>{button('清空',()=>{setStaged(new Map());setReview('');})}{button('应用更改',()=>setReview('apply'),true)}</View>
      {review==='apply' && <><ScrollView nestedScrollEnabled style={{maxHeight:200}}>{[...staged].map(([name,targets])=><Text key={name} style={note}>{name} → {targets.map(displayAgent).join('、')||'撤回全部分发'}</Text>)}</ScrollView>
        <View style={flow}>{button('取消',()=>setReview(''))}{button('确认应用',()=>void run(()=>apply(staged)),true)}</View></>}
    </View>}
    {local && !!items.length && <View style={flow}><Text style={{...note,flex:1}}>导入技能库后可管理分发</Text>{button('导入筛选结果',()=>setReview('import'))}</View>}
    {local && review==='import' && <View style={surface(colors)}><Text style={note}>将导入全部 {items.length} 个匹配项，包含其他页。</Text>
      <View style={flow}>{button('取消',()=>setReview(''))}{button('确认导入',()=>void run(()=>act('library/skills/import-all',{names:items.map(item=>item.name)})),true)}</View></View>}
    {busy && <Text style={note}>正在同步资源…</Text>}
    {!!error && <Text accessibilityRole="alert" style={{color:colors.red}}>{error}</Text>}
    {pager}
    {!visible.length && <View style={surface(colors)}><Text style={note}>{local?'没有匹配的本机技能':'没有匹配的库内技能，可从本机导入或安装。'}</Text></View>}
    <View style={{...surface(colors),padding:0,gap:0}}>{visible.map((item,index)=>{
      const targets = staged.get(item.name)??item.agents??[];
      return <View key={item.name} style={{padding:14,gap:9,borderTopWidth:index?1:0,borderColor:colors.line}}>
        <View style={{...flow,flexWrap:'nowrap'}}><View style={{flex:1,minWidth:0,gap:4}}>
          <Text numberOfLines={2} style={{fontWeight:'600',color:colors.text}}>{item.name}{staged.has(item.name)?'  · 待应用':''}</Text>
          {!!item.description && <Text numberOfLines={2} style={note}>{String(item.description)}</Text>}
        </View><Pressable accessibilityRole="button" accessibilityLabel={`${stars.has(item.name)?"取消收藏技能":"收藏技能"} ${item.name}`} onPress={()=>favorite(item.name)} style={{padding:9}}>
          <Text style={{fontSize:20,color:stars.has(item.name)?colors.purple:colors.muted}}>{stars.has(item.name)?'★':'☆'}</Text></Pressable></View>
        <View style={{...flow,justifyContent:'space-between'}}>
          {local?<Text style={note}>{item.agents?.map(displayAgent).join('、')}</Text>:<View style={flow}>{agents.map(({id,name})=><View key={id}>{button(name||displayAgent(id),()=>toggle(item,id),targets.includes(id))}</View>)}</View>}
          <View style={flow}>{local?button('导入',()=>void run(()=>act('library/skills/import',{name:item.name}))):button('编辑正文',()=>open(item))}
            {!local && !!item.source && button('更新',()=>update(item))}
            {!staged.has(item.name) && button('移除',()=>remove(item,local))}
          </View>
        </View>
      </View>;
    })}</View>
    </>}
  </View>;
}
