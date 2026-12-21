import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput, View } from "./ui";
import { useRpc } from '@getpaseo/plugin/client';
import { officialApi, usageLogs } from '../shared/contracts';
import { UsageChart } from './usage-chart';
import { flow, surface, heading, Tabs, type Colors } from './controls';
import { formatSeconds, object, safeDetail, type Row, rows, value } from './gateway-data';

type Props = {colors:Colors; revision:number};
const count = (number:unknown)=>Number(number)||0;
const short = (number:number)=>number>=1e6?`${(number/1e6).toFixed(2)}M`:number>=1e3?`${(number/1e3).toFixed(1)}k`:String(number);
const tokens = (row:Row)=>count(row.input)+count(row.output)+count(row.cache_read)+count(row.cache_write);
const money = (number:unknown)=>`$${count(number).toFixed(4)}`;

function useReport(path:string,revision:number) {
  const rpc = useRpc(officialApi);
  const [result,setResult] = useState<{path:string;data?:Row;error?:string}>({path:''});
  useEffect(()=>{
    let active = true;
    const timer = setTimeout(()=>{
      void rpc({path,method:'GET'}).then(response=>{
        if (!response.ok) throw new Error(response.error||'无法读取用量');
        if (active) setResult({path,data:response.data as Row});
      }).catch(error=>{if(active)setResult({path,error:String(error)});});
    },path.includes('&q=')?250:0);
    return ()=>{active=false;clearTimeout(timer);};
  },[rpc,path,revision]);
  const {data,error} = result.path===path?result:{};
  return {data:data??{},status:error?<Text accessibilityRole="alert" style={{color:'#d54949'}}>{error}</Text>:!data?<ActivityIndicator/>:null};
}

function Totals({data,colors}:{data:Row;colors:Colors}) {
  const stats = [['请求',short(count(data.calls))],['Token',short(tokens(data))],['已知费用',data.unpriced===data.calls?'—':money(data.cost)],['失败',String(count(data.errors))]];
  return <View style={flow}>{stats.map(([label,amount])=><View key={label} style={{flexBasis:112,flexGrow:1,gap:5,paddingVertical:5}}>
    <Text style={{color:colors.muted,fontSize:12}}>{label}</Text><Text style={{...heading(colors),fontSize:20}}>{amount}</Text>
  </View>)}</View>;
}

export function Balances({colors,revision}:Props) {
  const {data,status} = useReport('usage/quotas',revision);
  const quotas = rows(Array.isArray(data)?data:data.rows??data.quotas);
  return <View style={surface(colors)}><Text style={heading(colors)}>供应商余额</Text>{status}
    {!status && !quotas.length && <Text style={{color:colors.muted}}>暂无额度数据</Text>}
    {quotas.map((quota,index)=><View key={index} style={{gap:6}}>
      <View style={flow}><Text style={{flex:1,color:colors.text}}>{value(quota.name||quota.provider)}</Text><Text style={{color:colors.green}}>{value(quota.balance)}</Text></View>
      {rows(quota.windows).map((window,position)=><Text key={position} style={{fontSize:12,color:colors.muted}}>{value(window.name)} · {value(window.display)||`剩余 ${count(window.remaining)}%`}</Text>)}
      {!!quota.error && <Text style={{color:colors.red}}>{value(quota.error)}</Text>}
    </View>)}
  </View>;
}

function CallDetails({id,colors}:{id:string;colors:Colors}) {
  const {data,status}=useReport(`gateway/call?id=${id}`,0);
  return status??<Text selectable style={{color:colors.text,lineHeight:20}}>{safeDetail(data)}</Text>;
}

function GatewayCalls({colors,revision,compact}:Props & {compact:boolean}) {
  const {data,status}=useReport('providers',revision);
  const calls=rows(object(data.gateway).calls).map(call=>({...call,callId:value(call.id)}));
  return status??<RequestList data={{rows:calls}} colors={colors} compact={compact}/>;
}

function RequestList({data,colors,compact}:{data:Row;colors:Colors;compact:boolean}) {
  const [detail,setDetail] = useState<Row|null>(null);
  const entries = rows(data.rows);
  const note = {color:colors.muted,fontSize:12};
  return <View>
    {!entries.length && <Text style={note}>暂无请求记录</Text>}
    {entries.map((entry,index)=>{
      const status = value(entry.status)||'本地';
      const time = entry.t?new Date(value(entry.t)):null;
      return <Pressable key={index} accessibilityLabel={`请求详情 ${index+1}`} accessibilityRole="button" onPress={()=>setDetail(entry)}
        style={{...flow,flexWrap:'nowrap',paddingVertical:12,borderTopWidth:1,borderColor:colors.line}}>
        <View style={{flex:1,gap:5}}><Text numberOfLines={1} style={{color:colors.text,fontWeight:'500'}}>{value(entry.model)||'未知模型'}</Text>
          <Text numberOfLines={1} style={note}>{[time?.toLocaleTimeString()||value(entry.time),value(entry.agentName||entry.agent),value(entry.providerName||entry.provider)].filter(Boolean).join(' · ')}</Text></View>
        {!compact && !entry.callId && <Text style={note}>输入 {short(count(entry.in))} · 输出 {short(count(entry.out))}　{entry.priced?money(entry.cost):'—'}</Text>}
        <View style={{alignItems:'flex-end',gap:4}}><Text style={{...note,color:count(status)>=400?colors.red:colors.green}}>{status}</Text><Text style={note}>{formatSeconds(entry.ms)}</Text></View>
        <Text style={note}>›</Text>
      </Pressable>;
    })}
    {detail && <Modal visible transparent onRequestClose={()=>setDetail(null)}><View style={{flex:1,padding:16,justifyContent:'center',backgroundColor:'#0006'}}>
      <View style={{...surface(colors),maxHeight:'90%',width:'100%',maxWidth:720,alignSelf:'center'}}>
        <View style={flow}><Text style={{...heading(colors),flex:1}}>请求详情</Text><Pressable onPress={()=>setDetail(null)} style={{padding:10}}><Text style={{color:colors.purple}}>关闭</Text></Pressable></View>
        <ScrollView>{/^\d+$/.test(value(detail.callId))?<CallDetails id={value(detail.callId)} colors={colors}/>:<Text selectable style={{color:colors.text,lineHeight:20}}>{safeDetail(detail)}</Text>}</ScrollView>
      </View></View></Modal>}
  </View>;
}

export function DailySummary({colors,revision,compact,onLogs}:Props & {compact:boolean;onLogs:()=>void}) {
  const usage = useReport('usage?period=today',revision);
  const requests = useReport('usage/requests?period=today&limit=3',revision);
  return <>
    <View style={{flexDirection:compact?'column':'row',gap:12}}>
      <View style={{...surface(colors),flex:compact?undefined:2}}><Text style={heading(colors)}>今日用量</Text>{usage.status??<Totals data={usage.data} colors={colors}/>}</View>
      <View style={{flex:compact?undefined:1}}><Balances colors={colors} revision={revision}/></View>
    </View>
    <View style={surface(colors)}><View style={flow}><Text style={{...heading(colors),flex:1}}>最近请求</Text>
      <Pressable accessibilityRole="button" onPress={onLogs} style={{padding:8}}><Text style={{color:colors.purple}}>全部日志 ›</Text></Pressable></View>
      {requests.status??<RequestList data={requests.data} colors={colors} compact={compact}/>}
    </View>
  </>;
}

export function UsagePage({colors,revision,compact,initialTab}:Props & {compact:boolean;initialTab:string}) {
  const [tab,setTab] = useState(initialTab);
  const [period,setPeriod] = useState('today');
  const [metric,setMetric] = useState('tokens');
  const [dimension,setDimension] = useState('models');
  const [offset,setOffset] = useState(0);
  const [filters,setFilters] = useState<Record<string,string>>({});
  const [picker,setPicker] = useState('');
  const [showCalls,setShowCalls] = useState(false);
  const [refresh,setRefresh] = useState(0);
  const [confirmClear,setConfirmClear] = useState(false);
  const [clearing,setClearing] = useState(false);
  const [clearNotice,setClearNotice] = useState('');
  const logRpc = useRpc(usageLogs);
  const logs = tab==='requests';
  const path = logs?`usage/requests?period=${period}&limit=50&offset=${offset}&${new URLSearchParams(filters)}`:`usage?period=${period}`;
  const {data,status} = useReport(path,revision+refresh);
  const deleteLogs = async () => {
    if (clearing) return;
    setClearing(true); setClearNotice('');
    try {
      const result = await logRpc({action:'clear'});
      if (!result.ok) throw new Error(result.error||'删除日志失败');
      setConfirmClear(false);
      setClearNotice(result.message||'日志已删除');
      setOffset(0);
      setRefresh(value=>value+1);
    } catch (caught) { setClearNotice(String(caught)); }
    finally { setClearing(false); }
  };
  const update = (change:Record<string,string>)=>{setFilters({...filters,...change});setOffset(0);setPicker('');};
  const score = (row:Row)=>metric==='tokens'?tokens(row):count(row[metric]);
  const groups = rows(data[dimension]).sort((first,second)=>score(second)-score(first));
  const note = {color:colors.muted,fontSize:13};
  const button = (label:string,action:()=>void)=><Pressable accessibilityRole="button" onPress={action} style={{padding:11,borderRadius:8,backgroundColor:colors.pill}}><Text style={{color:colors.text,fontSize:13}}>{label}</Text></Pressable>;
  return <View style={{gap:14}}>
    <View style={{...flow,justifyContent:'space-between'}}>
      <Tabs colors={colors} active={tab} select={setTab} items={[["overview","概览"],["rank","排行"],["requests","请求日志"]]}/>
      <Tabs colors={colors} active={period} select={id=>{setOffset(0);setPeriod(id);}} items={[["today","今天"],["7d","7 天"],["30d","30 天"],["all","全部"]]}/>
    </View>
    {logs?<>
      <View style={{...flow,justifyContent:'space-between'}}>
        {button(showCalls?'收起近期网关记录':'查看近期网关记录与原始详情',()=>setShowCalls(!showCalls))}
        <Pressable accessibilityRole="button" onPress={()=>{setClearNotice('');setConfirmClear(true);}} style={{padding:11,borderRadius:8,backgroundColor:colors.red+'1f'}}>
          <Text style={{color:colors.red,fontSize:13}}>删除日志</Text>
        </Pressable>
      </View>
      {confirmClear && <View style={surface(colors)}>
        <Text style={{color:colors.text,fontSize:14,fontWeight:'600'}}>删除全部请求日志与用量统计？</Text>
        <Text style={note}>会先备份 Magpie TS 的 usage.jsonl，再清空全部请求日志并重置用量统计。此操作不可撤销。</Text>
        <View style={flow}>
          {button(clearing?'删除中…':'确认删除',()=>void deleteLogs())}
          {button('取消',()=>setConfirmClear(false))}
        </View>
      </View>}
      {!!clearNotice && <Text accessibilityRole="alert" selectable style={{color:clearNotice.includes('失败')||clearNotice.includes('Error')?colors.red:colors.green,fontSize:12}}>{clearNotice}</Text>}
      {showCalls && <View style={surface(colors)}><Text style={heading(colors)}>近期网关记录 · 不受日志筛选影响</Text><GatewayCalls colors={colors} revision={revision} compact={compact}/></View>}
      <TextInput accessibilityLabel="搜索请求" placeholder="搜索模型、供应商、会话" placeholderTextColor={colors.muted} style={{color:colors.text,backgroundColor:colors.card,padding:12,borderRadius:10}} value={filters.q||''} onChangeText={query=>update({q:query})}/>
      <View style={flow}>{[['agent','Agent'],['provider','供应商'],['purpose','用途']].map(([key,title])=><View key={key}>{button(`${filters[key]||title}  ⌄`,()=>setPicker(picker===key?'':key))}</View>)}</View>
      {!!picker && <Tabs colors={colors} active={filters[picker]||''} select={id=>update({[picker]:id})} items={[["","全部"],...((data[picker+'s'] as (Row|string)[])||[]).map(item=>typeof item==='string'?[item,item]:[value(item.id),value(item.name||item.id)])]}/>}
      <View style={{...flow,justifyContent:'space-between'}}>
        <Tabs colors={colors} active={filters.failed?'failed':filters.retried?'retry':''} select={id=>update({failed:id==='failed'?'1':'',retried:id==='retry'?'1':''})} items={[["","全部"],["failed","失败"],["retry","重试后成功"]]}/>
        <Tabs colors={colors} active={filters.via||''} select={via=>update({via})} items={[["","所有来源"],["gateway","网关"]]}/>
      </View>
      {status??<View style={surface(colors)}><Text style={heading(colors)}>共 {count(data.total)} 条请求</Text><Totals data={data} colors={colors}/>
        <RequestList data={data} colors={colors} compact={compact}/>
        <View style={flow}>{offset>0&&button('上一页',()=>setOffset(offset-50))}{offset+50<count(data.total)&&button('下一页',()=>setOffset(offset+50))}</View>
      </View>}
    </>:status??<>
      {tab==='overview' && <View style={surface(colors)}><Totals data={data} colors={colors}/>
        <Text style={note}>输入 {short(count(data.input))} · 输出 {short(count(data.output))} · 缓存读取 {short(count(data.cache_read))} · 写入 {short(count(data.cache_write))}</Text>
        <Text style={note}>网关调用统计 · {count(data.unpriced)} 条未计价</Text></View>}
      <View style={surface(colors)}>
        <View style={{...flow,justifyContent:'space-between'}}><Text style={heading(colors)}>{tab==='rank'?'用量排行':'用量趋势'}</Text>
          <Tabs colors={colors} active={metric} select={setMetric} items={[["tokens","Token"],["cost","费用"],["calls","请求"]]}/></View>
        {tab==='overview'?<UsageChart series={rows(data.series)} groups={rows(data.agents)} value={score} metric={metric} colors={colors} wide={!compact}/>:<>
          <Tabs colors={colors} active={dimension} select={setDimension} items={[["models","模型"],["agents","Agent"],["providers","供应商"]]}/>
          {!groups.length && <Text style={note}>暂无排行数据</Text>}
          {groups.map((group,index)=><View key={index} style={{gap:7,paddingVertical:6}}>
            <View style={flow}><Text style={note}>{index+1}</Text><Text style={{color:colors.text,flex:1}}>{value(group.model||group.provider||group.id)}</Text>
              <Text style={note}>{metric==='cost'?money(score(group)):short(score(group))}</Text></View>
            <View style={{width:`${100*score(group)/(score(groups[0])||1)}%`,height:4,backgroundColor:colors.purple,borderRadius:3}}/>
          </View>)}
        </>}
      </View>
    </>}
  </View>;
}
