import { useEffect, useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { officialApi } from "../shared/contracts";
import { Tabs, type Colors } from './controls';
import { carryTargets, type Agent } from './panel-data';
import { GroupCopy, SessionGroupActions } from './session-group-actions';
import { copyText } from '@getpaseo/plugin/client/ui';
import { SessionDetails, type DetailSession } from './session-details';
import { CarryDialog, SessionDialog } from './session-dialog';

type Session = DetailSession & {
  title?:string; gateway?:boolean; read_only?:boolean; wsl?:string; deletable?:boolean; undeletable?:string;
  size?:number; cost?:number; messages?:number; provider?:string;
};
type Trash = { key: string; agent?: string; id?: string; title?: string; cwd?: string; deleted?: string };
type Manage = { sessions?: Session[]; agents?: { agent: string; name?: string; icon?: string; count?: number; deletable?: boolean }[]; agent?: string; trash?: Trash[]; trashDir?: string; recording?: boolean; recorded?: boolean; home?: string; reads?: { asked?: boolean; gateway?: boolean; all?: boolean; found?: { agent: string; name?: string; icon?: string; on?: boolean }[] } };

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
  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => setSnapshot((data as Manage) ?? {}), [data]);
  const first = agents[0]?.id;
  const available = agents.some(item => item.id === agent);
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
  const deletePicked = async () => { if (!picked.size) return; try { await post("sessions/delete", { agent, ids: [...picked] }); setPicked(new Set()); setSelecting(false); await reload(); setNotice("已移入回收站"); } catch (e) { setError(String(e)); } };
  const copyResume = async (s: Session) => { if (!s.resume) return; try { await copyText(s.resume); setNotice("继续命令已复制"); } catch { setNotice(s.resume); } };
  const deleteOne = async (s: Session) => { if (s.undeletable || s.deletable === false) { setError("此会话为只读，无法删除"); return; } try { const result = await post("sessions/delete", { agent, ids: [s.id] }) as { deleted?: string[]; refused?: { error: string }[] }; await reload(); if (result.refused?.length) throw new Error(result.refused.map(r => r.error).join("；")); if (!result.deleted?.includes(s.id)) throw new Error("后端未确认删除此会话"); setNotice("已移入回收站"); } catch (e) { setError(String(e)); } };
  const trash = (snapshot.trash ?? []).filter(item => !item.agent || agents.some(agent => agent.id === item.agent));
  const detail = list.find(item=>item.id===detailId);
  const agentTabs = agents.map(item=>[item.id,item.name]);
  return <View style={{ gap: 12 }}>
    <Tabs colors={c} active={agent} items={agentTabs} select={changeAgent}/>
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
      {!!snapshot.recording && <Text style={note}>网关会话记录已开启，文本保存在本机。</Text>}
      <Text style={note}>{groups.length} 个项目 · {list.length} 个会话</Text>
      <View style={{flexDirection:wide?'row':'column',gap:14,alignItems:'stretch'}}>
        <View style={{flex:wide?1:undefined,minWidth:0,gap:10}}>
      {!list.length && <View style={{ ...box, padding: 30 }}><Text style={text}>没有匹配会话</Text><Text style={note}>当前 Agent：{agent || "暂无"}</Text></View>}
      {groups.map(cwd => { const key = cwd || "(无工作目录)"; const items = list.filter(s => (s.cwd || "") === cwd); const isOpen = expanded.has(key); const newest = items[0]; const members = sessions.filter(s => s.agent === agent && (s.cwd || '') === cwd); const subtitle = newest?.title || newest?.id || ''; return <View key={key} style={{ borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 8, borderBottomWidth: isOpen ? 1 : 0, borderBottomColor: c.line }}><Pressable accessibilityLabel="展开项目会话" onPress={() => toggle(key)} style={{ flex: 1, padding: 16, flexDirection: "row", gap: 10, alignItems: "center" }}><Text style={{ ...text, width: 16 }}>{isOpen ? "⌄" : "›"}</Text><View style={{ flex: 1, gap: 4 }}><Text style={{ ...text, fontWeight: "600" }}>{cwd ? cwd.split(/[\\/]/).filter(Boolean).pop() : "未命名会话"} <Text style={note}>{shortPath(cwd, snapshot.home)}</Text></Text><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text numberOfLines={1} style={{ ...note, flexShrink: 1 }}>{subtitle}</Text><GroupCopy value={subtitle} color={c.muted} notify={setNotice} fail={setError}/></View></View></Pressable><View style={{ alignItems: "flex-end", gap: 3 }}><Text style={note}>{fmtDate(newest?.last || newest?.start)}</Text><Text style={note}>{items.length} 个会话</Text></View><SessionGroupActions cwd={cwd} members={members} colors={c} post={post} reload={() => reload()} notify={setNotice} migrated={migrated} fail={setError}/></View>
        {isOpen && items.map(session => {
          const active = detailId === session.id;
          const readOnly = session.read_only || !!session.undeletable || session.deletable === false;
          const meta = [session.provider,session.models?.map(model=>model.model).filter(Boolean).join(', '),
            fmtDate(session.last || session.start),session.messages != null && session.messages + ' 条消息',
            session.size && (session.size / 1048576).toFixed(1) + ' MB',session.gateway && '网关'].filter(Boolean).join(' · ');
          return <View key={session.id}>
            <View style={{padding:12,paddingLeft:wide?20:14,backgroundColor:active?c.purple+'12':'transparent',
              borderBottomWidth:1,borderBottomColor:c.line,flexDirection:'row',gap:10,alignItems:'center',flexWrap:'wrap'}}>
              <View style={{flexDirection:'row',alignItems:'center',gap:8,flexGrow:1,flexBasis:240,minWidth:0}}>
                {selecting && !readOnly && <Pressable accessibilityRole="checkbox" accessibilityState={{checked:picked.has(session.id)}}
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
                {!readOnly && <Pressable accessibilityRole="button" accessibilityLabel="删除会话" onPress={()=>setDeleteTarget(session)} style={{padding:9}}>
                  <Text style={{color:c.muted,fontSize:14}}>删除</Text>
                </Pressable>}
              </View>}
            </View>
            {!wide && active && <SessionDetails session={session} colors={c} post={post} notify={setNotice} fail={setError} onCarry={()=>setCarryId(session.id)}/>}
          </View>;
        })}
      </View>; })}
        </View>
        {wide && <View style={{...box,flex:1,minWidth:0,alignSelf:'flex-start'}}>
          {detail?<><Text style={{...text,fontWeight:'600'}}>{detail.title||detail.id}</Text>
            <SessionDetails key={detail.id} session={detail} colors={c} post={post} notify={setNotice} fail={setError} onCarry={()=>setCarryId(detail.id)}/></>:<Text style={note}>展开左侧项目，选择会话查看消息与详情</Text>}
        </View>}
      </View>
      {selecting && <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>{button(`已选 ${picked.size} 个`, () => setPicked(new Set(list.filter(item=>!item.read_only && !item.undeletable && item.deletable !== false).map(item=>item.id))))}{button("取消选择", () => { setSelecting(false); setPicked(new Set()); })}{button("移入回收站", () => void deletePicked())}</View>}
    </>}
    {showTrash && <View style={{ gap: 10 }}>{!trash.length && <View style={{ ...box, padding: 30 }}><Text style={text}>回收站为空</Text></View>}{trash.map(t => <View key={t.key} style={box}><Text style={{ ...text, fontWeight: "600" }}>{t.title || t.id || t.key}</Text><Text style={note}>{t.agent} · {t.cwd || ""}</Text><View style={{ flexDirection: "row", gap: 8 }}>{button("恢复", () => void post("sessions/restore", { key: t.key }).then(() => reload()).catch(e => setError(String(e))))}{button("永久删除", () => void post("sessions/purge", { keys: [t.key] }).then(() => reload()).catch(e => setError(String(e))))}</View></View>)}</View>}
    <Modal visible={deleteTarget !== null} transparent animationType="fade" onRequestClose={() => setDeleteTarget(null)}><View style={{ flex: 1, backgroundColor: "rgba(0,0,0,.35)", justifyContent: "center", padding: 20 }}><View style={{ ...box, maxWidth: 480, width: "100%", alignSelf: "center" }}><Text style={{ ...text, fontWeight: "600" }}>删除这个会话？</Text><Text style={note}>{deleteTarget?.title || deleteTarget?.id}</Text><Text style={note}>移入 Magpie 回收站，可恢复；正在写入的会话由后端保留。</Text>{button("取消", () => setDeleteTarget(null))}{button("确认删除", () => { const target = deleteTarget; setDeleteTarget(null); if (target) void deleteOne(target); })}</View></View></Modal>
    {!!error && <Text accessibilityRole="alert" style={{ color: "#d54949" }}>{error}</Text>}
    {!!notice && <Text style={note}>{notice}</Text>}
  </View>;
}
