/** Paseo-native panel. Layout reference: yetone/magpie c7ebb6f internal/gui/assets.
 * No iframe, public listener, browser-only DOM, or client-side Magpie TS credentials.
 */
import { type PluginAgentPanelProps, useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput, View } from "./ui";
import { officialApi, panelPreferences } from "../shared/contracts";
import { pluginDisplayName, nativeIcon } from "../shared/plugin-identity";
import { officialIcons } from "./official-icons";
import { modelIds, savedModelIds, formHeaders, preservedProviderSettings } from './provider-form';
import { ProviderModels } from './provider-models';
import {ProviderLimits,limitsFrom,limitsPayload} from './provider-limits';
import {HeaderEditor} from './header-editor';
import {RateWindows,rateDraft,ratePayload} from './rate-windows';
import {BalanceEditor,balanceFrom,balancePayload} from './balance-editor';
import {capabilityPayload} from './provider-capabilities';
import { ProviderAdvanced,emptyAdvanced,advancedFrom,advancedPayload } from './provider-advanced';
import { providerIcons } from './provider-icons';
import { customIconLabels } from './custom-icons';
import { setLanguage } from './i18n';
import { ProvidersList, type ProviderRow } from './providers-list';
import { ProviderIcon } from './provider-icon';
import { I_agents, I_sessions, I_providers, I_usage, I_trash } from './nav-icons';
import { GatewayPage } from './gateway-page';
import { RoutingGroups } from './routing-groups';
import { LibraryPage } from './library-page';
import { SessionsPage } from './sessions-page';
import { MaskingPage } from './masking-page';
import { TrashPage } from './trash-page';
import { UsagePage, DailySummary, Balances } from './usage-page';
import { AgentCards, ModelChoices } from './agent-home';
import { Tabs, flow } from './controls';
import { normalizeState, optionId, isModel, sessionAgents, type Agent, type Field, type State } from './panel-data';
import { formatSeconds, gatewayModels } from './gateway-data';
import type { Preferences } from '../shared/contracts';

const shield = {svg:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M12 2 3.5 5.5V11c0 5 3.5 8.5 8.5 11 5-2.5 8.5-6 8.5-11V5.5Z"/><path d="m8 12 2.7 2.7L16 9.4"/></svg>'};
const nav = [
  {id:'agents',label:'Agent',icon:I_agents}, {id:'models',label:'模型',icon:I_providers},
  {id:'library',label:'资源库',icon:officialIcons.library},
  {id:'sessions',label:'会话',icon:I_sessions},
  {id:'usage',label:'用量',icon:I_usage}, {id:'masking',label:'脱敏',icon:shield},
] as const;
type Page = typeof nav[number]['id'] | 'settings' | 'trash';
type Detection={protocol:string;ok:boolean;status?:number;ms?:number;model?:string;error?:string;base?:string};
type DetectionOutput={results?:Detection[];models?:{model:string;results:Detection[]}[]};
type Provider = { baseAPI?: "chat"|"responses"|"anthropic"|"gemini"|"decide"; icon?: string; iconFrom?: string; id: string; name: string; chat?: string; anthropic?: string; responses?: string; gemini?:string; decide?:string; models?: unknown[]; key?: string; preset?: string };
type Providers = { providers: Provider[]; presets: (Provider & { kind?: string })[] };
const freshForm = { id: "", name: "", key: "", url: "", protocol: "chat", preset: "", models: "", icon: "", iconFrom: "" };

export function MagpieManagerPanel({ theme }: Pick<PluginAgentPanelProps, "theme">) {
  const rpc = useRpc(officialApi);
  const [width,setWidth] = useState(0);
  const compact = width < 860;
  const [page,setPage] = useState<Page>('agents');
  const [previous,setPrevious] = useState<Page>('agents');
  const [modelTab,setModelTab] = useState('providers');
  const [agentFilter,setAgentFilter] = useState('');
  const [staged,setStaged] = useState(new Map<string,string[]>());
  const [usageTab,setUsageTab] = useState('overview');
  const [revision,setRevision] = useState(0);
  const preferences = useRpc(panelPreferences);
  const [prefs,setPrefs] = useState<Preferences>({theme:'system',language:'zh',models:[],skills:[],recent:[]});
  const appearance = prefs.theme;
  useEffect(()=>{setLanguage(prefs.language);},[prefs.language]);
  const savePreference = useCallback((patch:Parameters<typeof preferences>[0])=>{
    void preferences(patch).then(setPrefs).catch(error=>setError(String(error)));
  },[preferences]);
  useEffect(()=>savePreference({}),[savePreference]);
  const favorite = (id:string)=>savePreference({list:'models',value:id,add:!prefs.models.includes(id)});
  const surface = theme.colors.surface0.replace("#", "");
  const themeDark = surface.length === 6 && (parseInt(surface.slice(0, 2), 16) * .299 + parseInt(surface.slice(2, 4), 16) * .587 + parseInt(surface.slice(4, 6), 16) * .114) < 128;
  const dark = appearance === "dark" || appearance === "system" && themeDark;
  const c = { bg: dark ? "#1b1c20" : "#f2f2f5", card: dark ? "#25262c" : "#ffffff", text: dark ? "#ededf1" : "#202124", muted: dark ? "#9c9ca6" : "#686b77", line: dark ? "#34353b" : "#e4e5e9", pill: dark ? "#303139" : "#f0f0f3", purple: dark ? "#a5a0ff" : "#624bdb", green: "#16a56b", red: "#d54949" };
  const [state, setState] = useState<State | null>(null);
  const [vendors, setVendors] = useState<Providers>({ providers: [], presets: [] });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<Agent | null>(null);
  const [picker, setPicker] = useState<{ agent: Agent; field: Field } | null>(null);
  const [form, setForm] = useState(freshForm);
  const [editing, setEditing] = useState(false);
  const [iconPicker,setIconPicker]=useState(false);const [iconSearch,setIconSearch]=useState('');const [imageUrl,setImageUrl]=useState('');const [imageUrlOpen,setImageUrlOpen]=useState(false);
  const [advancedDraft,setAdvancedDraft]=useState(emptyAdvanced);
  const [rateWindows,setRateWindows]=useState(()=>rateDraft(null));
  const [balance,setBalance]=useState(()=>balanceFrom());
  useEffect(()=>{if(editing){const p=vendors.providers.find(p=>p.id===form.id) as unknown as Record<string,unknown>|undefined;setRateWindows(rateDraft(p?.rateWindows));setBalance(balanceFrom(p));}},[editing,form.id]);
  const [limitsDraft,setLimitsDraft]=useState(()=>limitsFrom());
  useEffect(()=>{if(editing)setLimitsDraft(limitsFrom(vendors.providers.find(p=>p.id===form.id) as unknown as Record<string,unknown>));},[editing,form.id]);
  const [moreEndpoints,setMoreEndpoints]=useState(false);const [advancedProvider,setAdvancedProvider]=useState(false);const [endpointDraft,setEndpointDraft]=useState<Record<string,string>>({});const [headerDraft,setHeaderDraft]=useState('{}');
  const [showKey,setShowKey]=useState(false);const [detectModel,setDetectModel]=useState('');const [providerResult,setProviderResult]=useState('');const [detections,setDetections]=useState<DetectionOutput|null>(null);const [listedModels,setListedModels]=useState<{id:string;name?:string}[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<Provider | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState<Agent | null>(null);
  const [section, setSection] = useState<unknown>(null);
  const [loadedPath,setLoadedPath] = useState('');
  const [search, setSearch] = useState("");const [maskAccounts,setMaskAccounts]=useState(true);
  const generation = useRef(0);
  const call = useCallback(async (path: string, body?: unknown) => {
    const r = await rpc({ path, method: body === undefined ? "GET" : "POST", body });
    if (!r.ok) throw new Error(r.error ?? "Magpie TS 请求失败");
    return r.data;
  }, [rpc]);
  const sessionAgent = agentFilter || sessionAgents(state?.agents ?? [])[0]?.id || '';
  const path = page==='agents'?'state':page==='models'?'providers':
    page==='library'?'library':page==='sessions'?(sessionAgent ? `sessions/manage?agent=${encodeURIComponent(sessionAgent)}` : 'sessions/manage'):'';
  const refresh = useCallback(async (rescan = false) => {
    const ticket = ++generation.current;
    setError(''); setRevision(value=>value+1); setLoading(!!path);
    if (!path) return;
    try {
      const [result, current] = await Promise.all([
        rescan && path === 'state' ? call('agents/rescan', {}) : call(path),
        path.startsWith('sessions/manage?') ? call('state') : undefined,
      ]);
      if (ticket!==generation.current) return;
      if (current) setState(normalizeState(current as Parameters<typeof normalizeState>[0]));
      if (path==='state') setState(normalizeState(result as Parameters<typeof normalizeState>[0]));
      else if (path==='providers') setVendors(result as Providers);
      else setSection(result);
      setLoadedPath(path);
    } catch (error) {
      if (ticket===generation.current) setError(String(error));
    } finally { if (ticket===generation.current) setLoading(false); }
  }, [call,path]);
  useEffect(() => { void refresh(); return () => { generation.current++; }; }, [refresh]);
  const [notice,setNotice] = useState('');
  const act = async (path: string, body: unknown, after?: () => void) => {
    if (busy) return;
    setBusy(true); setError("");
    setNotice('');
    try {
      const result = await call(path, body) as {notice?:string} | null;
      after?.();
      await refresh();
      if (result?.notice) setNotice(result.notice);
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  };
  const changeGroup = async (action: 'save' | 'delete', body: unknown) => {
    if (busy) throw new Error('请等待当前操作完成');
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await call(`groups/${action}`, body) as {notice?: string};
      await refresh();
      if (result?.notice) setNotice(result.notice);
    } finally { setBusy(false); }
  };
  const providerInspect = async (list:boolean,each=false) => {
    const snapshot=form;if(busy)return;if(!snapshot.url.trim()){setError('先填写 Base URL');return;}
    if(each&&!modelIds(snapshot.models).length){setError('先选择或填写需要检测的模型');return;}
    setBusy(true);setError('');setProviderResult('');setDetections(null);
    try {const body:Record<string,unknown>={id:snapshot.id,name:snapshot.name,key:snapshot.key,preset:snapshot.preset,...endpointDraft,[snapshot.protocol]:snapshot.url,headers:formHeaders(headerDraft),...advancedPayload(advancedDraft)};
      if(!list){body.protocol=snapshot.protocol;body.base=snapshot.url;body.model=detectModel;body.picked=modelIds(snapshot.models);if(each)body.detectModels=modelIds(snapshot.models).slice(0,30);if(snapshot.protocol!=='decide')body[snapshot.protocol]='';}
      if(list&&snapshot.id)body.typed=true;
      const result=await call(list?(snapshot.id?'provider/models':'provider/list'):'provider/detect',body) as {models?:{id:string;name?:string}[];provider?:{models?:{id:string;name?:string}[]};dropped?:string[];results?:Detection[]};
      if(list){const models=snapshot.id?result.provider?.models:result.models;if(!Array.isArray(models))throw new Error('模型接口返回缺少模型列表');setListedModels(models);if(result.dropped?.length)setForm(v=>({...v,models:modelIds(v.models).filter(id=>!result.dropped!.includes(id)).join(', ')}));setProviderResult(`获取到 ${models.length} 个模型；勾选后保存。${result.dropped?.length?` 已移除来源不再提供的 ${result.dropped.length} 个选择。`:''}`);}else {setDetections(result as DetectionOutput);if(each&&modelIds(snapshot.models).length>30)setProviderResult('本次按官方上限检测前 30 个模型。');}
    }catch(e){setError(String(e));}finally{setBusy(false);}
  };
  const go = (target:Page,agent='') => {
    if (busy || page===target) return;
    setNotice('');
    if (target==='settings' || target==='trash') setPrevious(page);
    if (target==='sessions') setAgentFilter(agent || sessionAgents(state?.agents ?? [])[0]?.id || '');
    if (target==='library') setAgentFilter(agent);
    if (target==='models') setModelTab('providers');
    if (target==='usage') setUsageTab('overview');
    setPage(target); setSearch(''); setLoadedPath(''); setSection(null);
  };
  const text = { color: c.text, fontSize: 14 };
  const muted = { color: c.muted, fontSize: 13 };
  const card = { backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: 14, overflow: "hidden" as const };
  const row = { padding: 16, gap: 12, flexDirection: "row" as const, alignItems: "center" as const, flexWrap: "wrap" as const };
  const input = { color: c.text, backgroundColor: c.pill, borderRadius: 7, padding: 11, fontSize: 14, minHeight: 42 };
  const button = (title: string, action: () => void, danger = false) => <Pressable accessibilityRole="button" disabled={busy} onPress={action} style={{ paddingVertical: 9, paddingHorizontal: 12, borderRadius: 7, backgroundColor: c.pill, opacity: busy ? .5 : 1 }}><Text style={{ color: danger ? c.red : c.text, fontSize: 13 }}>{title}</Text></Pressable>;
  const detectionRow=(r:Detection,key:string)=><View key={key} style={{padding:10,borderWidth:1,borderColor:c.line,borderRadius:7,gap:4}}><View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}><Text style={{...text,fontWeight:'600'}}>{r.protocol}</Text><Text style={{color:r.ok?c.green:c.red}}>{r.ok?'可用':'未通过'}{r.status?` · HTTP ${r.status}`:''}{r.ms!==undefined?` · ${formatSeconds(r.ms)}`:''}</Text></View>{!!r.model&&<Text selectable style={muted}>{r.model}</Text>}{!!r.base&&<Text selectable style={muted}>{r.base}</Text>}{!!r.error&&<Text selectable style={{color:c.red}}>{r.error}</Text>}</View>;
  const providerField=(label:string,children:React.ReactNode)=><View style={{flexDirection:'row',gap:16,alignItems:'flex-start'}}><Text style={{...muted,width:compact?62:76,textAlign:'right',paddingTop:10}}>{label}</Text><View style={{flex:1,minWidth:0,gap:8}}>{children}</View></View>;
  const modal = (visible: boolean, close: () => void, title: string, children: React.ReactNode) => visible && <Modal visible={visible} transparent animationType="fade" onRequestClose={close}><View style={{ flex: 1, backgroundColor: "rgba(0,0,0,.35)", justifyContent: "center", padding: compact ? 12 : 40 }}><View style={{ ...card, width: "100%", maxWidth: 640, maxHeight: "90%", alignSelf: "center" }}><View style={row}><Text style={{ ...text, fontWeight: "600", flex: 1 }}>{title}</Text>{button("关闭", close)}</View><ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>{children}</ScrollView></View></View></Modal>;
  const navigation = <View style={{flexDirection:'row',flex:compact?undefined:1,justifyContent:'center',gap:3,backgroundColor:c.card,
    borderTopWidth:compact?1:0,borderColor:c.line,padding:compact?6:0}}>
    {nav.map(item=>{
      const selected = item.id===page;
      const color = selected?c.purple:c.muted;
      return <Pressable key={item.id} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{selected}}
        disabled={busy} onPress={()=>go(item.id)} style={{flex:compact?1:undefined,paddingHorizontal:compact?0:12,
          alignItems:'center',justifyContent:'center',flexDirection:compact?'column':'row',minHeight:compact?49:40,
          gap:compact?4:7,borderRadius:10,backgroundColor:selected?c.purple+'18':'transparent'}}>
        <Icon icon={item.icon} color={color} size={compact?19:17}/>
        <Text style={{color,fontWeight:selected?'600':'400',fontSize:compact?12:14}}>{item.label}</Text>
      </Pressable>;
    })}
  </View>;
  return <View onLayout={event=>setWidth(event.nativeEvent.layout.width)} style={{flex:1,minWidth:0,minHeight:0,backgroundColor:c.bg}}>
    <View style={{...flow,flexWrap:'nowrap',paddingHorizontal:compact?14:22,minHeight:58,backgroundColor:c.card,borderBottomWidth:1,borderColor:c.line}}>
      <Icon icon={nativeIcon} size={26} color={c.text}/><Text style={{...text,fontWeight:'700',fontSize:17}}>{pluginDisplayName}</Text>
      {compact?<View style={{flex:1}}/>:navigation}
      {loading?<ActivityIndicator color={c.purple}/>:button('刷新',()=>{ setNotice(''); void refresh(true); })}
      <Pressable accessibilityRole="button" accessibilityLabel="回收站" disabled={busy}
        onPress={()=>{ if (page==='trash') { setPage(previous==='trash'?'agents':previous); setSearch(''); setLoadedPath(''); setSection(null); } else go('trash'); }}
        style={{padding:10,borderRadius:10,backgroundColor:page==='trash'?c.pill:'transparent'}}>
        <Icon icon={I_trash} color={page==='trash'?c.purple:c.text} size={20}/>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={page==='settings'?'关闭设置':'设置'} disabled={busy}
        onPress={()=>go(page==='settings'?previous:'settings')} style={{padding:10,borderRadius:10,backgroundColor:page==='settings'?c.pill:'transparent'}}>
        <Icon icon={officialIcons.settings} color={page==='settings'?c.purple:c.text} size={20}/>
      </Pressable>
    </View>
    <ScrollView key={page} style={{flex:1,minHeight:0}} keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:compact?12:24,paddingBottom:36,gap:16,maxWidth:1380,width:'100%',alignSelf:'center'}}>
      {!!error && <View accessibilityRole="alert" style={{...card,padding:14}}><Text selectable style={{color:c.red}}>{error}</Text>{button('重试',()=>void refresh(true))}</View>}
      {!!notice && <View style={{...card,padding:12,gap:6}}>
        <Text selectable accessibilityLiveRegion="polite" style={text}>{notice}</Text>
        {button("关闭",()=>setNotice(''))}
      </View>}
      {page==='settings' && <>
        <View style={flow}><Text style={{...text,flex:1,fontSize:18,fontWeight:'600'}}>设置</Text>{button('返回',()=>go(previous))}</View>
        <View style={{...card,padding:14,gap:6}}>
          <Text style={{...text,fontWeight:'600'}}>{pluginDisplayName}{prefs.gatewayAddress ? " · " + prefs.gatewayAddress : ""}</Text>
          <Text selectable style={muted}>Agent 接入仅影响之后从 Paseo 打开的交互会话。插件使用私有配置目录，不覆盖终端里的日常配置。技能和 MCP 扫描读取本机资源。</Text>
        </View>
        <View style={{...card,...row}}><Text style={text}>外观</Text><Tabs colors={c} items={[["system","跟随 Paseo"],["light","浅色"],["dark","深色"]]} active={appearance} select={theme=>savePreference({theme:theme as Preferences['theme']})}/></View>
        <View style={{...card,...row}}><Text style={text}>语言</Text><Tabs colors={c} items={[["zh","简体中文"],["en","English"]]} active={prefs.language} select={language=>savePreference({language:language as Preferences['language']})}/></View>
      </>}
      {page==='agents' && <>
        {state && <AgentCards state={state} colors={c} compact={compact} busy={busy} open={setDetail} select={setPicker} jump={go}
          connect={(agent,on)=>on?void act(`agents/connect/${agent.id}`,{}):setConfirmDisconnect(agent)}/>}
        {state && <RoutingGroups colors={c} busy={busy || loading} revision={revision} read={call} change={changeGroup}/>}
        <DailySummary colors={c} revision={revision} compact={compact} onLogs={()=>{go('usage');setUsageTab('requests');}}/>
      </>}
      {page==='models' && <>
        <Tabs colors={c} items={[["providers","供应商"],["all","全部模型"],["gateway","网关"]]} active={modelTab} select={setModelTab} disabled={busy}/>
        {modelTab==='providers' && <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap:"wrap" }}><TextInput accessibilityLabel="查找供应商" style={{ ...input, flex: 1, minWidth: 150 }} placeholder="查找供应商" placeholderTextColor={c.muted} value={search} onChangeText={setSearch} />{button(maskAccounts?"账号打码：开":"账号打码：关",()=>setMaskAccounts(!maskAccounts))}{button("＋ 添加供应商", () => { setForm(freshForm);setAdvancedDraft({...emptyAdvanced});setIconPicker(false);setImageUrlOpen(false);setIconSearch('');setImageUrl('');setEndpointDraft({});setHeaderDraft('{}');setMoreEndpoints(false);setAdvancedProvider(false); setShowKey(false);setDetectModel('');setProviderResult('');setDetections(null);setListedModels([]);setEditing(true); })}</View>
          <View style={card}><ProvidersList providers={vendors.providers.filter(p=>(p.name+' '+p.id).toLowerCase().includes(search.toLowerCase())) as unknown as ProviderRow[]} masked={maskAccounts} busy={busy} colors={c} onToggle={(id,on)=>void act(on?'provider/on':'provider/off',{id})} onEdit={id=>{const p=vendors.providers.find(v=>v.id===id);if(!p)return;const protocol=p.baseAPI || (p.chat?"chat":p.anthropic?"anthropic":p.responses?"responses":p.gemini?"gemini":"decide");setForm({ ...freshForm, id: p.id, name: p.name, models:savedModelIds(p.models).join(', '), icon: p.icon??'', iconFrom:p.iconFrom??'', url: p[protocol] || "", protocol, preset: p.preset ?? "" });setIconPicker(false);setImageUrlOpen(false);setIconSearch('');setImageUrl(p.iconFrom??'');setEndpointDraft({chat:p.chat??'',responses:p.responses??'',anthropic:p.anthropic??'',gemini:p.gemini??'',decide:p.decide??''});setHeaderDraft(JSON.stringify((p as Provider & {headers?:unknown}).headers??{},null,2));setAdvancedDraft(advancedFrom(p as unknown as Record<string,unknown>));setMoreEndpoints(false);setAdvancedProvider(false);setShowKey(false);setDetectModel('');setProviderResult('');setDetections(null);setListedModels([]); setEditing(true);}}/>
            {!vendors.providers.length && !loading && <View style={{ padding: 40, gap: 10, alignItems: "center" }}><Text style={text}>尚未添加供应商</Text><Text style={muted}>添加订阅供应商或自定义中转，配置 URL 和 API Key。</Text></View>}
          </View>
          <Balances colors={c} revision={revision}/>
        </>}
        {modelTab==='all' && <View style={{...card,padding:16}}><ModelChoices colors={c} preferences={prefs} favorite={favorite} busy={busy}
          options={gatewayModels(vendors).map(item=>({value:item.id,group:item.providerName}))}/></View>}
        {modelTab==='gateway' && <GatewayPage data={vendors} colors={c} loading={loading} refresh={refresh}/>}
      </>}
      {page==='library' && loadedPath===path && !!section && <LibraryPage data={section} colors={c} compact={compact} initialAgent={agentFilter}
        staged={staged} setStaged={setStaged} lock={setBusy}
        favorites={prefs.skills} favorite={value=>savePreference({list:'skills',value,add:!prefs.skills.includes(value)})}/>}
      {page==='sessions' && loadedPath===path && !!section && <SessionsPage key={path} data={section} agents={sessionAgents(state?.agents ?? [])} agent={agentFilter} colors={c} wide={width>=980} changeAgent={setAgentFilter}/>}
      {page==='usage' && <UsagePage colors={c} compact={compact} revision={revision} initialTab={usageTab}/>}
      {page==='masking' && <MaskingPage colors={c} revision={revision} hideAccounts={()=>setMaskAccounts(true)}/>}
      {page==='trash' && <TrashPage colors={c} compact={compact} revision={revision}/>}
    </ScrollView>
    {compact && navigation}
    {picker && modal(true,()=>setPicker(null),`${picker.agent.name} · ${picker.field.label}`,<>
      {!!picker.field.gone && <Text style={muted}>{picker.field.gone}</Text>}
      {picker.field.unserved?.map(group=><View key={group.value} style={{gap:3}}>
        {group.pick ? button(group.label||group.value,()=>void act("set",{agent:picker.agent.id,field:picker.field.key,value:group.value},()=>setPicker(null))) : <Text style={muted}>{group.label||group.value}</Text>}
        <Text style={muted}>{group.why}</Text>
      </View>)}
      <ModelChoices colors={c} options={picker.field.options} current={picker.field.value} model={isModel(picker.field)} preferences={prefs} favorite={favorite} busy={busy}
        choose={option=>void act('set',{agent:picker.agent.id,field:picker.field.key,value:option.value},()=>{
          if (option.value && isModel(picker.field)) savePreference({list:'recent',value:optionId(option),add:true});
          setPicker(null);
        })}/>
      {!!error && <Text style={{color:c.red}}>{error}</Text>}
    </>)}
    {modal(!!detail, () => setDetail(null), `${detail?.name ?? ""} · 详情`, <><Text selectable style={muted}>{detail?.path}</Text>{detail?.fields.map(f => <View key={f.key} style={{ gap: 6 }}><Text style={muted}>{f.label}</Text>{button(f.value || "默认", () => { setPicker({ agent: detail, field: f }); setDetail(null); })}</View>)}</>)}
    {modal(editing, () => {if(!busy)setEditing(false);}, form.id ? "编辑供应商" : "自定义供应商", <>
      {!form.id && <><Text style={muted}>供应商预设</Text><ScrollView horizontal contentContainerStyle={{ gap: 6 }}>{button("自定义中转", () => {setForm(freshForm);setEndpointDraft({});setAdvancedDraft({...emptyAdvanced});setHeaderDraft('{}');setDetections(null);setListedModels([]);})}{vendors.presets.map(p => button(p.name, () => setForm({ ...freshForm, preset: p.id, name: p.name, icon:p.icon??'', iconFrom:p.iconFrom??'', url: p.chat || p.anthropic || p.responses || "", protocol: p.chat ? "chat" : p.anthropic ? "anthropic" : "responses" })))}</ScrollView></>}
      {providerField('名称',<TextInput accessibilityLabel="供应商名称" placeholder="例如 My Relay" placeholderTextColor={c.muted} value={form.name} onChangeText={v=>setForm({...form,name:v})} style={input}/>)}
      {providerField('Base URL',<><View style={{ flexDirection: "row", gap: 0, flexWrap: "wrap",backgroundColor:c.pill,borderRadius:8,padding:3 }}>{["chat", "responses", "anthropic", "gemini", "decide"].map(p => button(`${form.protocol === p ? "● " : ""}${({chat:'OpenAI 兼容',responses:'OpenAI Responses',anthropic:'Anthropic 兼容',gemini:'Gemini 兼容',decide:'System One'} as Record<string,string>)[p]}`, () => {setEndpointDraft(v=>({...v,[form.protocol]:form.url}));setForm({...form,protocol:p,url:endpointDraft[p]||form.url});}))}</View>
      <TextInput accessibilityLabel="供应商 Base URL" value={form.url} onChangeText={v => setForm({ ...form, url: v })} style={input} autoCapitalize="none" autoCorrect={false} placeholder="https://api.example.com/v1" placeholderTextColor={c.muted} />
      <TextInput accessibilityLabel="协议检测模型" placeholder="试用模型；留空从供应商列表选择" placeholderTextColor={c.muted} value={detectModel} onChangeText={setDetectModel} style={input}/>
      <View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>{button('测试所选协议',()=>void providerInspect(false))}{button('逐个检测已选模型',()=>void providerInspect(false,true))}</View>
      <Text style={muted}>测试协议会向供应商发送简短请求，可能产生费用。</Text>{!!providerResult&&<Text selectable style={muted}>{providerResult}</Text>}{detections&&<View style={{gap:8}}>{detections.models?.length?detections.models.map(m=><View key={m.model} style={{gap:6}}><Text style={{...text,fontWeight:'600'}}>{m.model}</Text>{m.results.map((r,i)=>detectionRow(r,`${m.model}:${i}`))}</View>):detections.results?.map((r,i)=>detectionRow(r,String(i)))}{!detections.results?.length&&!detections.models?.length&&<Text style={muted}>检测未返回结果。</Text>}</View>}</>)}
      {providerField('API 密钥',<><View style={{flexDirection:'row',gap:10,alignItems:'center'}}><TextInput accessibilityLabel="供应商 API 密钥" value={form.key} onChangeText={v=>setForm({...form,key:v})} style={{...input,flex:1,minWidth:0}} placeholder={form.id?'留空保留原密钥':'粘贴 API 密钥'} placeholderTextColor={c.muted} autoCapitalize="none" autoCorrect={false} secureTextEntry={!showKey}/>{button(showKey?'隐藏':'显示',()=>setShowKey(!showKey))}</View><Text style={muted}>密钥保存在插件私有目录，请勿分享 catalog.json。</Text></>)}
      {providerField('图标',<><View style={{flexDirection:'row',gap:10,alignItems:'center',flexWrap:'wrap'}}><ProviderIcon icon={form.icon} name={form.name||'中转'} color={c.text} size={32}/>{button('获取站点图标',()=>{const current=form;if(!current.url.trim()){setError('先填写 Base URL');return;}setBusy(true);setError('');void call('icons/favicon',{url:current.url,name:current.name}).then(value=>{const icon=(value as {icon?:string}).icon;if(!icon)throw new Error('站点未返回图标');setForm(previous=>previous.url===current.url&&previous.name===current.name?{...previous,icon,iconFrom:''}:previous);}).catch(e=>setError(String(e))).finally(()=>setBusy(false));})}{button('图片地址…',()=>setImageUrlOpen(!imageUrlOpen))}{button('内置图标',()=>setIconPicker(!iconPicker))}{button('使用名称默认图标',()=>setForm({...form,icon:'',iconFrom:''}))}</View>{imageUrlOpen&&<View style={{gap:8}}><TextInput accessibilityLabel="图标图片地址" autoCapitalize="none" value={imageUrl} onChangeText={setImageUrl} placeholder="https://example.com/icon.png" placeholderTextColor={c.muted} style={input}/>{button('使用图片地址',()=>{let url:string;try{const parsed=new URL(imageUrl);if(parsed.protocol!=='https:')throw new Error();url=parsed.href;}catch{setError('填写 HTTPS 图片地址');return;}setBusy(true);setError('');void call('icons/url',{url,base:form.url,name:form.name}).then(value=>{const result=value as {icon?:string;failed?:string};if(result.failed)throw new Error(result.failed);if(!result.icon)throw new Error('未返回图片图标');setForm(v=>({...v,icon:result.icon!,iconFrom:url}));setImageUrlOpen(false);}).catch(e=>setError(String(e))).finally(()=>setBusy(false));})}</View>}{iconPicker&&<View style={{gap:8}}><TextInput accessibilityLabel="搜索内置图标" placeholder="查找图标…" placeholderTextColor={c.muted} value={iconSearch} onChangeText={setIconSearch} style={input}/><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{[...new Set([...vendors.presets.map(p=>p.icon),...providerIcons])].filter((name):name is string=>!!name&&name!=='generic'&&!name.includes(':')&&(`${name} ${customIconLabels[name]??''}`).toLowerCase().includes(iconSearch.toLowerCase())).sort().map(name=><Pressable key={name} accessibilityRole="button" accessibilityLabel={`内置图标 ${customIconLabels[name]||name}`} accessibilityState={{selected:form.icon===name}} disabled={busy} onPress={()=>{setForm(v=>({...v,icon:name,iconFrom:''}));setIconPicker(false);}} style={{padding:8,borderWidth:1,borderColor:form.icon===name?c.purple:c.line,borderRadius:7,alignItems:'center',gap:4,width:100}}><ProviderIcon icon={name} name={name} color={c.text}/><Text numberOfLines={1} style={{...muted,fontSize:11}}>{customIconLabels[name]||name}</Text></Pressable>)}</View></View>}</>)}
      <ProviderModels models={listedModels} value={form.models} onChange={models=>setForm(v=>({...v,models}))} busy={busy} colors={c}/>
      {providerField('模型',<><View style={{flexDirection:'row',gap:8,alignItems:'center'}}><TextInput accessibilityLabel="供应商模型 ID" placeholder="模型 ID，逗号分隔" placeholderTextColor={c.muted} value={form.models} onChangeText={v=>setForm({...form,models:v})} style={{...input,flex:1,minWidth:0}} autoCapitalize="none"/>{button('获取模型',()=>void providerInspect(true))}</View><Text style={muted}>可选：获取后勾选或直接填写模型 ID；新增时留空由 Magpie TS 自动获取；编辑时显示当前选择，清空表示不选择模型。</Text></>)}
      {providerField('',<>{button(`${advancedProvider?'⌄':'›'} 高级`,()=>setAdvancedProvider(!advancedProvider))}{advancedProvider&&<><HeaderEditor key={form.id||'new'} value={headerDraft} onChange={setHeaderDraft} colors={c} busy={busy}/><ProviderAdvanced provider={vendors.providers.find(p=>p.id===form.id) as unknown as Record<string,unknown>} value={advancedDraft} onChange={setAdvancedDraft} colors={c} busy={busy}/><ProviderLimits provider={vendors.providers.find(p=>p.id===form.id) as unknown as Record<string,unknown>} value={limitsDraft} onChange={setLimitsDraft} colors={c} busy={busy} rateEditor={<RateWindows value={rateWindows} onChange={setRateWindows} colors={c} busy={busy}/>} balanceEditor={<BalanceEditor value={balance} onChange={setBalance} colors={c} busy={busy} check={form.id?async body=>call('provider/balance',{id:form.id,...body,headers:formHeaders(headerDraft)}):undefined}/>}/></>}{button(`${moreEndpoints?'⌄':'›'} 更多端点`,()=>setMoreEndpoints(!moreEndpoints))}{moreEndpoints&&['chat','responses','anthropic','gemini','decide','catalog'].filter(k=>k!==form.protocol).map(k=><View key={k} style={{gap:6}}><Text style={muted}>{({chat:'OpenAI 地址',responses:'Responses 地址',anthropic:'Anthropic 地址',gemini:'Gemini 地址',decide:'System One 地址',catalog:'目录'} as Record<string,string>)[k]}</Text><TextInput accessibilityLabel={`额外端点 ${k}`} autoCapitalize="none" value={endpointDraft[k]??(k==='catalog'?String((vendors.providers.find(p=>p.id===form.id) as unknown as {catalog?:string})?.catalog??''):'')} onChangeText={v=>setEndpointDraft(d=>({...d,[k]:v}))} style={input}/></View>)}</>)}
      <View style={{flexDirection:'row',justifyContent:'flex-end',alignItems:'center',gap:10,borderTopWidth:1,borderTopColor:c.line,paddingTop:16}}>{!!form.id&&<Pressable accessibilityRole="button" accessibilityLabel="移除供应商" disabled={busy} onPress={()=>{const p=vendors.providers.find(p=>p.id===form.id);setConfirmDelete({...(p??{}),id:form.id,name:p?.name||form.name||form.id} as Provider);}} style={{marginRight:'auto',paddingVertical:9,paddingHorizontal:12,borderRadius:7,borderWidth:1,borderColor:c.red,backgroundColor:'transparent',opacity:busy?.5:1}}><Text style={{color:c.red,fontSize:13}}>移除</Text></Pressable>}{button('取消',()=>setEditing(false))}{button(busy ? "保存中…" : form.id?'保存':'添加', () => {
        if (!form.name.trim() || (!form.id && !form.key.trim())) { setError("名称和新供应商 API Key 为必填项"); return; }
        try { const u = new URL(form.url); if (!["https:", "http:"].includes(u.protocol)) throw new Error(); } catch { setError("请填写有效的 HTTP 或 HTTPS Base URL"); return; }
        let headers:Record<string,string>;try{const value=JSON.parse(headerDraft);if(!value||Array.isArray(value)||typeof value!=='object'||Object.values(value).some(v=>typeof v!=='string'))throw new Error();headers=value;advancedPayload(advancedDraft);for(const [endpoint,address] of Object.entries(endpointDraft)){if(endpoint!=='catalog'&&address.trim()&&!['http:','https:'].includes(new URL(address).protocol))throw new Error();}}catch(e){setError(`配置校验失败：${String(e)}`);return;}
        const existing = vendors.providers.find(p => p.id === form.id);
        let limits;try{limits={...limitsPayload(limitsDraft),rateWindows:ratePayload(rateWindows),...balancePayload(balance),catalog:endpointDraft.catalog??(vendors.providers.find(p=>p.id===form.id) as unknown as {catalog?:string})?.catalog??''};}catch(e){setError(String(e));return;}
        const preserved=capabilityPayload({...preservedProviderSettings(existing as unknown as Record<string,unknown>),...limits},existing as unknown as Record<string,unknown>);
        void act("provider/save", { ...preserved,baseAPI:form.protocol, chat:'',responses:'',anthropic:'',gemini:'',decide:'',...endpointDraft,headers,...capabilityPayload(advancedPayload(advancedDraft),existing as unknown as Record<string,unknown>), id: form.id || form.name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") || "relay", name: form.name.trim(), icon:form.icon, iconFrom:form.iconFrom, key: form.key.trim(), preset: form.preset, [form.protocol]: form.url.trim(), new: !form.id, models:modelIds(form.models),...(form.id?{noModels:!modelIds(form.models).length}:{}) }, () => { setEditing(false); setForm(freshForm); });
      })}</View>
      {!!error && <Text selectable style={{ color: c.red }}>{error}</Text>}
    </>)}
    {modal(!!confirmDelete, () => setConfirmDelete(null), "删除供应商", <><Text style={text}>删除 {confirmDelete?.name}？依赖此供应商的模型将失去此入口。</Text>{button("确认删除", () => confirmDelete && void act("provider/delete", { id: confirmDelete.id }, () => { setConfirmDelete(null); setEditing(false); setForm(freshForm); }), true)}</>)}
    {modal(!!confirmDisconnect, () => setConfirmDisconnect(null), "断开接入", <><Text style={text}>将 {confirmDisconnect?.name} 恢复为接入前的配置。</Text>{button("确认断开", () => confirmDisconnect && void act(`agents/disconnect/${confirmDisconnect.id}`, {}, () => setConfirmDisconnect(null)))}</>)}
  </View>;
}
