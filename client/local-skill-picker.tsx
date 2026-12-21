import { useEffect, useMemo, useRef, useState } from 'react';
import { useRpc } from '@getpaseo/plugin/client';
import { localSkills, type LocalSkillScan } from '../shared/contracts';
import { ActivityIndicator, Pressable, Text, TextInput, View } from './ui';
import { agentLabels } from './panel-data';
import { flow, surface, type Colors } from './controls';
import { useLanguage } from './i18n';

const size = 20;

export function LocalSkillPicker({ colors:c, agent, disabled, installed, choose }: {
  colors:Colors; agent:string; disabled:boolean; installed:string[]; choose:(path:string)=>void;
}) {
  const rpc = useRpc(localSkills);
  const lang = useLanguage();
  const t = (zh:string,en:string)=>lang==='en'?en:zh;
  const [data,setData] = useState<LocalSkillScan>();
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [query,setQuery] = useState('');
  const [root,setRoot] = useState(-1);
  const [page,setPage] = useState(0);
  const generation = useRef(0);
  async function scan() {
    const id = ++generation.current;
    setLoading(true);
    setError('');
    try {
      const result = await rpc({});
      if (id!==generation.current) return;
      setData(result);
      setRoot(-1);
      setPage(0);
    } catch(e) {
      if (id===generation.current) setError(e instanceof Error?e.message:String(e));
    } finally {
      if (id===generation.current) setLoading(false);
    }
  }
  useEffect(()=>{void scan(); return ()=>{generation.current++;};},[]);
  useEffect(()=>{setRoot(-1);setPage(0);},[agent]);
  const roots = useMemo(()=> (data?.roots??[]).map((r,i)=>({...r,i})).filter(r=>{
    if(!agent)return true;
    const id=(agentLabels[agent]??agent).toLowerCase();
    return r.label.toLowerCase().split(" · ")[0]===id || r.path.startsWith("~/."+agent+"/");
  }),[data,agent]);
  const matches = useMemo(()=>{
    const q=query.trim().toLowerCase();
    return (data?.items??[]).filter(item=>(root===-1 ? !agent || roots.some(r=>item.roots.includes(r.i)) : item.roots.includes(root)) &&
      (!q || item.name.toLowerCase().includes(q) || item.path.toLowerCase().includes(q)));
  },[query,root,data,agent,roots]);
  const pages=Math.max(1,Math.ceil(matches.length/size));
  const note={color:c.muted,fontSize:13,lineHeight:19};
  const have=new Set(installed);
  const button=(label:string,press:()=>void,active=false,key?:number)=>
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={label} disabled={loading||disabled}
      onPress={press} style={{backgroundColor:active?c.purple+'20':c.pill,borderRadius:8,paddingHorizontal:10,minHeight:38,justifyContent:'center'}}>
      <Text style={{fontSize:13,color:active?c.purple:c.text}}>{label}</Text>
    </Pressable>;
  const pager=pages>1 && <View style={{...flow,justifyContent:'space-between'}}>
    {page>0?button('上一页',()=>setPage(page-1)):<View/>}
    <Text style={note}>{page+1} / {pages}</Text>
    {page+1<pages?button('下一页',()=>setPage(page+1)):<View/>}
  </View>;
  return <View style={surface(c)}>
    {loading ? <View style={flow}><ActivityIndicator color={c.purple}/><Text style={note}>{t('正在扫描本地技能…','Scanning local skills…')}</Text></View> :
      <View style={{...flow,justifyContent:'space-between'}}>
        <Text style={{...note,flex:1}}>{t(`匹配 ${matches.length} / ${data?.items.length??0} 项`,`${matches.length} of ${data?.items.length??0} matches`)}</Text>
        {button(t('重新扫描','Rescan'),()=>void scan())}
      </View>}
    {!!error && <Text accessibilityRole="alert" style={{color:c.red}}>{error}</Text>}
    {data && !loading && <>
      {!!data.skipped && <Text style={note}>{t(`有 ${data.skipped} 个目录或文件无法读取。`,`${data.skipped} folders or files could not be read.`)}</Text>}
      {data.truncated && <Text style={note}>{t('已达到一万个目录的上限，结果不完整。','Reached the 10,000-folder limit. Results are incomplete.')}</Text>}
      <TextInput accessibilityLabel="搜索本地技能" placeholder={t('搜索名称或路径','Search names or paths')} placeholderTextColor={c.muted}
        value={query} autoCapitalize="none" onChangeText={q=>{setQuery(q);setPage(0);}}
        style={{color:c.text,backgroundColor:c.pill,borderRadius:8,padding:12,fontSize:14}}/>
      {roots.length>1 && <View style={flow}>
        {button(t('全部来源','All sources'),()=>{setRoot(-1);setPage(0);},root===-1)}
        {roots.map(({i,label})=>button(label==='Shared'?t('共享','Shared'):label,()=>{setRoot(i);setPage(0);},root===i,i))}
      </View>}
      {root>=0 && data.roots[root] && <Text selectable style={note}>{data.roots[root].path}</Text>}
      {!matches.length && <Text style={note}>{data.items.length?t('没有匹配的技能。','No matches.'):t('未找到 SKILL.md。其他目录可通过「安装技能」指定路径。','No SKILL.md found. Enter a different folder in Install skills.')}</Text>}
      {pager}
      {matches.slice(page*size,(page+1)*size).map(item=>
        <Pressable key={item.path} accessibilityRole="button" disabled={disabled}
          accessibilityLabel={t('查看本地技能 ','View local skill ')+item.name}
          onPress={()=>choose(item.path)} style={{gap:4,borderTopWidth:1,borderColor:c.line,paddingVertical:10}}>
          <View style={{...flow,flexWrap:'nowrap'}}>
            <Text style={{color:c.text,fontSize:14,fontWeight:'600',flex:1}}>{item.name}</Text>
            <Text style={{...note,color:c.purple}}>{have.has(item.name)?t('库内同名 ›','In library ›'):t('查看 ›','Review ›')}</Text>
          </View>
          <Text style={note}>{item.roots.map(i=>data.roots[i].label==='Shared'?t('共享','Shared'):data.roots[i].label).join(' · ')}</Text>
          <Text style={note}>{item.path}</Text>
        </Pressable>)}
      {pager}
    </>}
  </View>;
}
