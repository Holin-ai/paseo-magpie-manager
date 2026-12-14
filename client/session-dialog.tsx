import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useState, type ReactNode } from 'react';
import { copyText, Icon } from '@getpaseo/plugin/client/ui';
import { flow, heading, surface, type Colors } from './controls';
import { officialIcons } from './official-icons';
import { agentLabels, type carryTargets } from './panel-data';
import type { Carry, DetailSession } from './session-details';

export function SessionDialog({colors, title, close, busy, children, action, confirm, disabled, danger}: {
  colors: Colors; title: string; close: () => void; busy: boolean; children: ReactNode;
  action?: string; confirm?: () => void; disabled?: boolean; danger?: boolean;
}) {
  const accent = danger ? colors.red : colors.purple;
  const button = { minHeight: 42, paddingHorizontal: 16, borderRadius: 9, justifyContent: 'center' as const };
  return <Modal visible transparent animationType="fade" onRequestClose={() => { if (!busy) close(); }}>
    <View style={{flex:1, backgroundColor:'rgba(0,0,0,.45)', justifyContent:'center', padding:12}}>
      <Pressable accessibilityLabel="关闭弹窗" disabled={busy} onPress={close} style={{position:'absolute',top:0,bottom:0,left:0,right:0}}/>
      <View style={{...surface(colors),width:'100%',maxWidth:500,maxHeight:'92%',alignSelf:'center'}}>
        <Text style={heading(colors)}>{title}</Text>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:12}}>{children}</ScrollView>
        <View style={{...flow,justifyContent:'flex-end'}}>
          <Pressable accessibilityRole="button" disabled={busy} onPress={close} style={{...button,backgroundColor:colors.pill}}>
            <Text style={{color:colors.text}}>{action ? '取消' : '关闭'}</Text>
          </Pressable>
          {!!action && <Pressable accessibilityRole="button" disabled={busy || disabled} onPress={confirm}
            style={{...button,backgroundColor:accent+'1c',opacity:busy || disabled ? .55 : 1}}>
            <Text style={{color:accent,fontWeight:'600'}}>{busy ? '处理中…' : action}</Text>
          </Pressable>}
        </View>
      </View>
    </View>
  </Modal>;
}

type Target = ReturnType<typeof carryTargets<Carry>>[number];
export function CarryDialog({session, targets, colors, close, post}: {
  session: DetailSession & {title?:string}; targets: Target[]; colors: Colors; close: () => void;
  post: (path:string, body:unknown) => Promise<unknown>;
}) {
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const target = targets.find(item => item.agent === selected);
  const note = {color:colors.muted,fontSize:13,lineHeight:20};
  const run = async () => {
    if (!target || busy || result) return;
    setBusy(true);
    setError('');
    try {
      const output = target.convert ? await post('sessions/carry', {
        agent:session.agent, id:session.id, to:target.agent, open:false,
      }) as {command?:string} : target;
      if (!output.command) throw new Error('Magpie 未返回继续命令');
      setResult(output.command);
      try { await copyText(output.command); }
      catch { setError('自动复制失败，请手动复制下方命令。'); }
    } catch (error) { setError(String(error)); }
    finally { setBusy(false); }
  };
  return <SessionDialog colors={colors} title="换 Agent 继续" busy={busy} close={close}
    action={result ? undefined : target?.convert ? '转换并复制命令' : '复制命令'} disabled={!target} confirm={run}>
    <View style={{gap:4}}>
      <Text style={note}>来自 {agentLabels[session.agent] || session.agent}</Text>
      <Text numberOfLines={2} style={{color:colors.text,fontWeight:'600'}}>{session.title || session.id}</Text>
      {!!session.cwd && <Text selectable style={note}>{session.cwd}</Text>}
    </View>
    {!result && targets.map(item => {
      const active = item === target;
      return <Pressable key={item.agent} accessibilityRole="button" accessibilityLabel={`继续到 ${item.name}`}
        accessibilityState={{selected:active}} disabled={busy} onPress={() => { setSelected(item.agent); setError(''); }}
        style={{...flow,flexWrap:'nowrap',borderWidth:1,borderColor:active ? colors.purple : colors.line,
          borderRadius:10,padding:12,backgroundColor:active ? colors.purple+'12' : colors.card}}>
        <Icon icon={officialIcons[item.agent === 'claude' ? 'claudecode-color' : item.agent] ?? officialIcons[item.icon || ''] ?? 'Terminal'} size={22} color={colors.text}/>
        <View style={{flex:1,gap:3}}>
          <Text style={{color:colors.text,fontWeight:'600'}}>{item.name}</Text>
          <Text style={note}>{item.convert ? '用当前对话新建会话，保留原会话' : '直接复制继续命令'}</Text>
        </View>
        {active && <Text style={{color:colors.purple}}>✓</Text>}
      </Pressable>;
    })}
    {!!result && !error && <Text style={note}>{target?.name} 继续命令已复制，请在终端运行。</Text>}
    {!!error && <Text selectable accessibilityRole="alert" style={{color:colors.red}}>{error}</Text>}
    {!!(result || (!target?.convert && target?.command)) && <Text selectable style={{color:colors.text,padding:12,backgroundColor:colors.pill,borderRadius:8}}>{result || target?.command}</Text>}
  </SessionDialog>;
}
