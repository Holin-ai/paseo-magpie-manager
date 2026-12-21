import { useEffect, useState } from "react";
import { Modal, Pressable, Switch, Text, TextInput, View } from "./ui";
import { useRpc } from "@getpaseo/plugin/client";
import { officialApi } from "../shared/contracts";
import { Tabs, type Colors } from './controls';
import { carryTargets, type Agent } from './panel-data';
import { GroupCopy, SessionGroupActions } from './session-group-actions';
import { copyText } from '@getpaseo/plugin/client/ui';
import { SessionDetails, type DetailSession } from './session-details';
import { CarryDialog, SessionDialog } from './session-dialog';

type Session = DetailSession & {
  title?:string; gateway?:boolean; originAgent?:string; wsl?:string; deletable?:boolean; undeletable?:string;
  size?:number; cost?:number; messages?:number; provider?:string;
};
type Trash = { key: string; agent?: string; id?: string; title?: string; cwd?: string; deleted?: string };
type Manage = { sessions?: Session[]; agent?: string; trash?: Trash[]; recording?: boolean; home?: string; reads?: { found?: { agent: string; name?: string; on?: boolean; host?:boolean }[] } };

const fmtDate = (v?: string) => { if (!v) return ""; const d = new Date(v); if (Number.isNaN(d.getTime())) return v; const ms = Date.now() - d.getTime(); const day = Math.floor(ms / 86400000); if (day < 1) return "今天"; if (day < 2) return "昨天"; if (day < 7) return `${day}天前`; if (day < 31) return `${Math.floor(day / 7)}周前`; return `${Math.floor(day / 30)}个月前`; };
const shortPath = (p?: string, home?: string) => { if (!p) return ""; if (home && p.startsWith(home)) return `~${p.slice(home.length) || ""}`; return p; };

export function SessionsPage({ data, colors: c, wide, changeAgent, agents, agent }: { data:unknown; agents:Agent[]; agent:string; colors:Colors; wide:boolean; changeAgent:(agent:string)=>void }) {
  const rpc = useRpc(officialApi);
  const [snapshot, setSnapshot] = useState<Manage>((data as Manage) ?? {});
  const [query, setQuery] = useState("");
  const [detailId, setDetailId] = useState('');
  const [carryId, setCarryId] = useState('');
  const [backup, setBackup] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [showTrash, setShowTrash] = useState(false);
  const [savingReads,setSavingReads] = useState(false);
  const [purgeTarget,setPurgeTarget] = useState<string>('');
  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => setSnapshot((data as Manage) ?? {}), [data]);
  const newestCwd = snapshot.sessions?.[0]?.cwd;
  useEffect(() => {
    if (newestCwd != null) setExpanded(prev => new Set([...prev, newestCwd || "(无工作目录)"]));
  }, [newestCwd]);
  const supported = agents.filter(item=>snapshot.reads?.found?.some(a=>a.agent===item.id));
  const first = supported[0]?.id ?? 'gateway';
  const gateway = agent === 'gateway';
  const available = gateway || supported.some(item => item.id === agent);
  useEffect(() => {
    if (!available && first) changeAgent(first);
  }, [available, first, changeAgent]);
  if (!available) return <Text style={{color:c.muted}}>{first ? '正在切换 Agent…' : '未检测到已安装的 Agent'}</Text>;
  const sessions = (snapshot.sessions ?? []).map(session => ({
    ...session, carry: carryTargets(session.agent, session.carry, agents),
  }));
  const carrying = sessions.find(session => session.agent === agent && session.id === carryId);
  const migrated = (destination: string, backup: string) => {
    setPicked(new Set());
    setSelecting(false);
    setDetailId('');
    setQuery('');
    setExpanded(previous => new Set([...previous, destination]));
    setBackup(backup);
  };
  const text = { color: c.text, fontSize: 14 };
  const note = { color: c.muted, fontSize: 13, lineHeight: 20 };
  const box = { borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, padding: 16, gap: 8 };
  const input = { ...text, backgroundColor: c.pill, borderRadius: 8, padding: 12 };
  const button = (label: string, fn: () => void, active = false) => <Pressable accessibilityRole="button" onPress={fn} style={{ paddingVertical: 9, paddingHorizontal: 12, borderRadius: 8, backgroundColor: active ? c.card : c.pill, borderWidth: active ? 1 : 0, borderColor: c.line }}><Text style={text}>{label}</Text></Pressable>;
  const reload = async (name = agent) => { const r = await rpc({ path: `sessions/manage${name ? `?agent=${encodeURIComponent(name)}` : ""}`, method: "GET" }); if (!r.ok) throw new Error(r.error ?? "会话刷新失败"); setSnapshot((r.data as Manage) ?? {}); setNotice("已刷新"); };
  const post = async (path: string, body: unknown) => { const r = await rpc({ path, method: "POST", body }); if (!r.ok) throw new Error(r.error ?? "操作失败"); return r.data; };
  const list = sessions.filter(s => s.agent === agent && `${s.title ?? ""} ${s.cwd ?? ""} ${s.id} ${(s.models ?? []).map(m => m.model).join(" ")}`.toLowerCase().includes(query.trim().toLowerCase()));
  const groups = [...new Set(list.map(s => s.cwd || ""))];
  const toggle = (key: string) => setExpanded(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const togglePick = (id: string) => setPicked(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const readEntry = snapshot.reads?.found?.find(item=>item.agent===agent);
  const changeReads = async (source:'agents'|'hostAgents'|'recording', on:boolean) => {
    if (savingReads) return;
    setSavingReads(true); setError(''); setNotice('');
    try {
      if (source === 'recording') await post("sessions/recording",{on});
      else await post("sessions/reads",{[source]:{[agent]:on}});
      setPicked(new Set()); setSelecting(false); setDetailId(''); setCarryId('');
      if (!on && source !== 'recording') setSnapshot(prev=>({...prev,sessions:[]}));
      await reload();
    } catch(e) { setError(String(e)); }
    finally { setSavingReads(false); }
  };
  const deletePicked = async () => {
    if (!picked.size) return;
    setError(''); setNotice('');
    try {
      const out = await post("sessions/delete", {agent, ids:[...picked]}) as {deleted?:string[]; refused?:{error:string}[]};
      const failed = [...picked].filter(id=>!out.deleted?.includes(id));
      setPicked(new Set(failed)); setSelecting(!!failed.length);
      await reload();
      if (failed.length || out.refused?.length) {
        setNotice('');
        throw Error(out.refused?.map(v=>v.error).join('，') || '部分会话未确认删除');
      }
      setNotice("已移入回收站");
    } catch(e) { setError(String(e)); }
  };
  const copyResume = async (s: Session) => { if (!s.resume) return; try { await copyText(s.resume); setNotice("继续命令已复制"); } catch { setNotice(s.resume); } };
  const deleteOne = async (s: Session) => { if (s.undeletable || s.deletable === false) { setError("此会话为只读，无法删除"); return; } try { const result = await post("sessions/delete", { agent, ids: [s.id] }) as { deleted?: string[]; refused?: { error: string }[] }; await reload(); if (result.refused?.length) throw new Error(result.refused.map(r => r.error).join("；")); if (!result.deleted?.includes(s.id)) throw new Error("后端未确认删除此会话"); setNotice("已移入回收站"); } catch (e) { setError(String(e)); } };
  const trash = (snapshot.trash ?? []).filter(item => !item.agent || item.agent === 'gateway' || agents.some(agent => agent.id === item.agent));
  const detail = list.find(item=>item.id===detailId);
  const agentTabs = [...supported.map(item=>[item.id,item.name]),['gateway','网关对话']];
  const sourceSwitch = (label:string, source:'agents'|'hostAgents'|'recording', on?:boolean) =>
    <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
      <Text style={{...text,flex:1}}>{label}</Text>
      <Switch accessibilityLabel={label} disabled={savingReads} value={!!on} onValueChange={value=>void changeReads(source,value)}/>
    </View>;
  return <View style={{ gap: 12 }}>
    <Tabs colors={c} active={agent} items={agentTabs} select={changeAgent} disabled={savingReads}/>
    {gateway ? <View style={{...box,padding:12}}>
      {sourceSwitch("记录网关对话","recording",snapshot.recording)}
      <Text style={note}>开启后仅保存新请求的提问和回复，自动脱敏，最多保留最近 200 条。关闭后已有记录仍可查看和删除。</Text>
    </View> : readEntry && <View style={{...box,padding:12}}>
      {sourceSwitch("显示插件会话","agents",readEntry.on)}
      {sourceSwitch("读取本机会话","hostAgents",readEntry.host)}
      <Text style={note}>本机历史只读，仅显示当前 Agent 最近的 200 个会话。</Text>
    </View>}
    {carrying && !!carrying.carry.length && <CarryDialog session={carrying} targets={carrying.carry} colors={c} post={post} close={()=>setCarryId('')}/>}
    {!!backup && <SessionDialog colors={c} title="迁移完成" busy={false} close={()=>setBackup('')}>
      <Text style={note}>原始文件和恢复清单已保存在以下位置</Text>
      <Text selectable style={text}>{backup}</Text>
    </SessionDialog>}
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <TextInput accessibilityLabel="搜索会话" value={query} onChangeText={setQuery} placeholder="搜索会话" placeholderTextColor={c.muted} style={{ ...input, flex: 1, minWidth: 150, maxWidth: 300 }} />
      {button("选择", () => { setSelecting(v => !v); setPicked(new Set()); })}
      {button(`回收站${trash.length ? ` ${trash.length}` : ""}`, () => setShowTrash(v => !v))}
    </View>
    {!showTrash && <>
      <Text style={note}>{gateway ? `${list.length} 个会话` : `${groups.length} 个项目 · ${list.length} 个会话`}</Text>
      <View style={{flexDirection:wide?'row':'column',gap:14,alignItems:'stretch'}}>
        <View style={{flex:wide?1:undefined,minWidth:0,gap:10}}>
      {!list.length && <View style={{ ...box, padding: 20 }}><Text style={text}>{query ? "没有匹配会话" : gateway ? "暂无网关对话" : "暂无会话"}</Text>
        {!query && !gateway && !readEntry?.host && <Text style={note}>要查看终端中的历史，请开启「读取本机会话」。</Text>}
      </View>}
      {groups.map(cwd => { const key = cwd || "(无工作目录)"; const items = list.filter(s => (s.cwd || "") === cwd); const isOpen = expanded.has(key) || !!query.trim(); const newest = items[0]; const members = sessions.filter(s => s.agent === agent && (s.cwd || '') === cwd); const subtitle = newest?.title || newest?.id || ''; return <View key={key} style={{ borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
        {!gateway &&
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 8, borderBottomWidth: isOpen ? 1 : 0, borderBottomColor: c.line }}><Pressable accessibilityLabel="展开项目会话" onPress={() => toggle(key)} style={{ flex: 1, padding: 16, flexDirection: "row", gap: 10, alignItems: "center" }}><Text style={{ ...text, width: 16 }}>{isOpen ? "⌄" : "›"}</Text><View style={{ flex: 1, gap: 4 }}><Text style={{ ...text, fontWeight: "600" }}>{cwd ? cwd.split(/[\\/]/).filter(Boolean).pop() : "未命名会话"} <Text style={note}>{shortPath(cwd, snapshot.home)}</Text></Text><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text numberOfLines={1} style={{ ...note, flexShrink: 1 }}>{subtitle}</Text><GroupCopy value={subtitle} color={c.muted} notify={setNotice} fail={setError}/></View></View></Pressable><View style={{ alignItems: "flex-end", gap: 3 }}><Text style={note}>{fmtDate(newest?.last || newest?.start)}</Text><Text style={note}>{items.length} 个会话</Text></View><SessionGroupActions cwd={cwd} members={members} colors={c} post={post} reload={() => reload()} notify={setNotice} migrated={migrated} fail={setError}/></View>
        }
        {(gateway || isOpen) && items.map(session => {
          const active = detailId === session.id;
          const undeletable = !!session.undeletable || session.deletable === false;
          const meta = [session.gateway ? session.originAgent : session.read_only ? '本机 · 只读' : '插件', session.provider,session.models?.map(model=>model.model).filter(Boolean).join(', '),
            fmtDate(session.last || session.start),session.messages != null && session.messages + ' 条消息',
            session.size && (session.size / 1048576).toFixed(1) + ' MB',session.gateway && '网关'].filter(Boolean).join(' · ');
          return <View key={session.id}>
            <View style={{padding:12,paddingLeft:wide?20:14,backgroundColor:active?c.purple+'12':'transparent',
              borderBottomWidth:1,borderBottomColor:c.line,flexDirection:'row',gap:10,alignItems:'center',flexWrap:'wrap'}}>
              <View style={{flexDirection:'row',alignItems:'center',gap:8,flexGrow:1,flexBasis:240,minWidth:0}}>
                {selecting && !undeletable && <Pressable accessibilityRole="checkbox" accessibilityState={{checked:picked.has(session.id)}}
                  onPress={()=>togglePick(session.id)}><Text style={{...text,fontSize:20}}>{picked.has(session.id)?'☑':'☐'}</Text></Pressable>}
                <Pressable accessibilityRole="button" accessibilityState={{expanded:active}} accessibilityLabel={'展开会话 '+(session.title || session.id)}
                  onPress={()=>setDetailId(active?'':session.id)} style={{flex:1,minWidth:0,gap:4}}>
                  <Text numberOfLines={1} style={{...text,fontWeight:'600'}}>{session.title || session.id}</Text>
                  <Text numberOfLines={2} style={note}>{meta || session.id.slice(0,8)}</Text>
                </Pressable>
                {typeof session.cost==='number' && <Text style={{...note,color:c.green}}>≈${session.cost.toFixed(3)}</Text>}
              </View>
              {!selecting && <View style={{flexDirection:'row',gap:8,alignItems:'center',flexWrap:'wrap',marginLeft:'auto'}}>
                {!!session.resume && button('继续',()=>void copyResume(session))}
                {!!session.carry.length && button('换 Agent 继续',()=>setCarryId(session.id),true)}
                {!undeletable && <Pressable accessibilityRole="button" accessibilityLabel="删除会话" onPress={()=>setDeleteTarget(session)} style={{padding:9}}>
                  <Text style={{color:c.muted,fontSize:14}}>删除</Text>
                </Pressable>}
              </View>}
            </View>
            {!wide && active && <SessionDetails key={session.last} session={session} colors={c} post={post} notify={setNotice} fail={setError} onCarry={()=>setCarryId(session.id)}/>}
          </View>;
        })}
      </View>; })}
        </View>
        {wide && <View style={{...box,flex:1,minWidth:0,alignSelf:'flex-start'}}>
          {detail?<><Text style={{...text,fontWeight:'600'}}>{detail.title||detail.id}</Text>
            <SessionDetails key={`${detail.id}:${detail.last}`} session={detail} colors={c} post={post} notify={setNotice} fail={setError} onCarry={()=>setCarryId(detail.id)}/></>:<Text style={note}>{gateway ? "选择会话查看消息与详情" : "展开左侧项目，选择会话查看消息与详情"}</Text>}
        </View>}
      </View>
      {selecting && <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>{button(`已选 ${picked.size} 个`, () => setPicked(new Set(list.filter(item=>!item.undeletable && item.deletable !== false).map(item=>item.id))))}{button("取消选择", () => { setSelecting(false); setPicked(new Set()); })}{button("移入回收站", () => void deletePicked())}</View>}
    </>}
    {showTrash && <View style={{ gap: 10 }}>{!trash.length && <View style={{ ...box, padding: 30 }}><Text style={text}>回收站为空</Text></View>}{trash.map(t => <View key={t.key} style={box}><Text style={{ ...text, fontWeight: "600" }}>{t.title || t.id || t.key}</Text><Text style={note}>{t.agent} · {t.cwd || ""}</Text><View style={{ flexDirection: "row", gap: 8 }}>{button("恢复", () => void post("sessions/restore", { key: t.key }).then(() => reload()).catch(e => setError(String(e))))}{button("永久删除", () => setPurgeTarget(t.key))}</View></View>)}</View>}
    {!!purgeTarget && <SessionDialog colors={c} title="确认永久删除？" busy={false} close={()=>setPurgeTarget('')}>
      <Text style={note}>永久删除后无法恢复。</Text>
      {button("永久删除",()=>{const key=purgeTarget; setPurgeTarget(''); setError('');
        void post("sessions/purge",{keys:[key]}).then(()=>reload()).catch(e=>setError(String(e)));
      })}
    </SessionDialog>}
    <Modal visible={deleteTarget !== null} transparent animationType="fade" onRequestClose={() => setDeleteTarget(null)}><View style={{ flex: 1, backgroundColor: "rgba(0,0,0,.35)", justifyContent: "center", padding: 20 }}><View style={{ ...box, maxWidth: 480, width: "100%", alignSelf: "center" }}><Text style={{ ...text, fontWeight: "600" }}>删除这个会话？</Text><Text style={note}>{deleteTarget?.title || deleteTarget?.id}</Text><Text style={note}>移入 Magpie TS 回收站，可恢复；正在写入的会话由后端保留。</Text>{button("取消", () => setDeleteTarget(null))}{button("确认删除", () => { const target = deleteTarget; setDeleteTarget(null); if (target) void deleteOne(target); })}</View></View></Modal>
    {!!error && <Text accessibilityRole="alert" style={{ color: "#d54949" }}>{error}</Text>}
    {!!notice && <Text style={note}>{notice}</Text>}
  </View>;
}
