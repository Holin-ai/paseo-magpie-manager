import { useState } from 'react';
import { Icon } from '@getpaseo/plugin/client/ui';
import { Pressable, Switch, Text, TextInput, View } from 'react-native';
import { officialIcons } from './official-icons';
import { flow, heading, surface, Tabs, type Colors } from './controls';
import { optionId, primaryAgents, type Agent, type Field, type Option, type State } from './panel-data';
import type { Preferences } from '../shared/contracts';

type Picker = { agent:Agent; field:Field };
export function AgentCards({state,colors,compact,busy,connect,open,select,jump}: {
  state:State; colors:Colors; compact:boolean; busy:boolean; connect:(agent:Agent,on:boolean)=>void;
  open:(agent:Agent)=>void; select:(picker:Picker)=>void; jump:(page:'library'|'sessions',agent:string)=>void;
}) {
  const [expanded,setExpanded] = useState(false);
  const others = state.agents.filter(agent=>!primaryAgents.includes(agent.id));
  const visible = primaryAgents.flatMap(id=>state.agents.filter(agent=>agent.id===id));
  if (expanded) visible.push(...others);
  const note = {color:colors.muted,fontSize:12};
  return <View style={{gap:12}}>
    <View style={flow}><Text style={{...heading(colors),flex:1}}>Agent</Text>
      {!!others.length && <Pressable onPress={()=>setExpanded(!expanded)} accessibilityRole="button" style={{padding:8}}><Text style={note}>{expanded?'收起其他 Agent':`其他 Agent · ${others.length}  ›`}</Text></Pressable>}
    </View>
    {!state.agents.length && <Text style={note}>Magpie 未发现可用的 Agent</Text>}
    <View style={{flexDirection:compact?'column':'row',flexWrap:compact?'nowrap':'wrap',gap:12}}>{visible.map(agent=>{
      const id = agent.id;
      const card = {...surface(colors),flexGrow:compact?0:1,flexBasis:compact?undefined:'30%' as const,minWidth:0};
      return <View key={id} style={card}>
        <View style={{...flow,flexWrap:'nowrap'}}>
          <Icon icon={officialIcons[id]??officialIcons[agent.icon??'']??'Terminal'} size={26} color={colors.text}/>
          <View style={{flex:1,gap:4}}><Text style={heading(colors)}>{agent.name}</Text>
            <Text style={{...note,color:agent.wired?colors.green:colors.muted}}>{agent.wired?'● 已接入':'○ 未接入'}</Text></View>
          <Switch disabled={busy} accessibilityLabel={`${agent.name} 接入 Magpie`} trackColor={{true:colors.green,false:colors.line}} value={!!agent.wired} onValueChange={on=>connect(agent,on)}/>
        </View>
        <View style={{borderRadius:10,backgroundColor:colors.pill,paddingHorizontal:10}}>
          {agent.fields.filter(field=>['model','effort'].includes(field.key)).map(field=>{
            const chosen = field.options.find(option=>option.value===field.value);
            const label = field.key==='model'?'模型':'思考等级';
            return <Pressable key={field.key} accessibilityRole="button" accessibilityLabel={`${agent.name} ${label}`} disabled={busy}
              onPress={()=>select({agent,field})} style={{...flow,flexWrap:'nowrap',minHeight:44}}>
              <Text style={note}>{label}</Text><Text numberOfLines={1} style={{flex:1,textAlign:'right',color:colors.text,fontSize:13,fontWeight:'500'}}>{chosen?.label || field.value || '默认'}</Text><Text style={note}>›</Text>
            </Pressable>;
          })}
        </View>
        <View style={{flexDirection:'row',marginTop:'auto'}}>{['资源','会话','设置'].map((title,index)=><Pressable key={title} accessibilityLabel={`${agent.name} ${title}`} accessibilityRole="button"
          onPress={()=>index===2?open(agent):jump(index===0?'library':'sessions',id)} style={{flex:1,alignItems:'center',justifyContent:'center',minHeight:38,borderRadius:9,backgroundColor:index===2?colors.purple+'16':'transparent'}}>
          <Text style={{fontSize:13,color:index===2?colors.purple:colors.text}}>{title}</Text></Pressable>)}</View>
      </View>;
    })}</View>
  </View>;
}

export function ModelChoices({options,colors,preferences,favorite,choose,busy,model=true,current}: {
  options:Option[]; colors:Colors; preferences:Preferences; favorite:(id:string)=>void;
  choose?:(option:Option)=>void; busy:boolean; model?:boolean; current?:string;
}) {
  const [tab,setTab] = useState('all');
  const [query,setQuery] = useState('');
  const [limit,setLimit] = useState(60);
  const recent = preferences.recent;
  const filtered = options.filter(option=>option.value && `${option.value} ${option.label??''} ${option.group??''} ${option.note??''}`.toLowerCase().includes(query.trim().toLowerCase()) &&
    (tab==='all'||(tab==='recent'?recent:preferences.models).includes(optionId(option))));
  if (tab==='recent') filtered.sort((first,second)=>recent.indexOf(optionId(first))-recent.indexOf(optionId(second)));
  const groups = new Map<string,Option[]>();
  for (const option of filtered.slice(0,limit)) {
    const group = tab==='recent'?'':option.group||'';
    if (!groups.has(group)) groups.set(group,[]);
    groups.get(group)!.push(option);
  }
  const note = {fontSize:12,color:colors.muted};
  return <View style={{gap:10}}>
    {model && <><TextInput accessibilityLabel="搜索模型" placeholder="搜索模型或供应商" placeholderTextColor={colors.muted} value={query} onChangeText={value=>{setQuery(value);setLimit(60);}} style={{padding:12,borderRadius:10,color:colors.text,backgroundColor:colors.pill}}/>
      <Tabs colors={colors} items={[["all","全部"],["favorite","收藏"],["recent","最近"]]} active={tab} select={value=>{setTab(value);setLimit(60);}}/></>}
    {choose && <Pressable disabled={busy} onPress={()=>choose({value:''})} style={{padding:10}}><Text style={{color:colors.purple}}>{options.find(option=>option.value==='')?.label||'Agent 默认'}</Text></Pressable>}
    {[...groups].map(([group,entries])=><View key={group} style={{gap:4}}>
      {!!group && <Text style={{...note,paddingVertical:5,fontWeight:'600'}}>{group} · {entries.length}</Text>}
      {entries.map(option=>{
        const id = optionId(option);
        const starred = preferences.models.includes(id);
        return <View key={option.value} style={{...flow,flexWrap:'nowrap',borderTopWidth:1,borderColor:colors.line}}>
          <Pressable accessibilityRole={choose?'button':'text'} disabled={!choose||busy} onPress={()=>choose?.(option)} style={{flex:1,minWidth:0,paddingVertical:10,gap:3}}>
            <Text selectable={!choose} style={{color:colors.text,fontWeight:'500'}}>{current===option.value?'✓  ':''}{option.label||option.value}</Text>
            {!!(option.label||option.note) && <Text selectable={!choose} style={note}>{[option.label?option.value:'',option.note].filter(Boolean).join(' · ')}</Text>}
          </Pressable>
          {model && <Pressable accessibilityRole="button" accessibilityLabel={`${starred?'取消收藏':'收藏'} ${option.value}`} onPress={()=>favorite(id)} style={{padding:9}}><Text style={{fontSize:20,color:starred?colors.purple:colors.muted}}>{starred?'★':'☆'}</Text></Pressable>}
        </View>;
      })}
    </View>)}
    {!filtered.length && <Text style={note}>{tab==='recent'?'还没有从面板选择过可用模型':tab==='favorite'?'暂无匹配的收藏':'没有匹配项'}</Text>}
    {filtered.length>limit && <Pressable onPress={()=>setLimit(limit+60)} style={{padding:12}}><Text style={note}>加载更多 · {limit}/{filtered.length}</Text></Pressable>}
  </View>;
}
