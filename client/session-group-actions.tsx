import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { copyText } from '@getpaseo/plugin/client/ui';
import { SessionDialog } from './session-dialog';
import type { Colors } from './controls';

type Member = { id:string; agent:string; wsl?:string; read_only?:boolean; gateway?:boolean; deletable?:boolean; undeletable?:string };
type Preview = { token:string; sessions:number; bytes:number; from:string; to:string };
type Report = (message:string) => void;

function formatBytes(bytes:number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export function GroupCopy({ value, color, notify, fail }: { value:string; color:string; notify:Report; fail:Report }) {
  return <Pressable accessibilityRole="button" accessibilityLabel="复制分组副标题" onPress={event => {
    event.stopPropagation();
    void copyText(value).then(() => notify('已复制')).catch(error => fail(String(error)));
  }} style={{padding:8}}><Text style={{color,fontSize:18}}>⧉</Text></Pressable>;
}

export function SessionGroupActions({cwd, members, colors, post, reload, notify, fail, migrated}: {
  cwd:string; members:Member[]; colors:Colors; post:(path:string,body:unknown)=>Promise<unknown>;
  reload:()=>Promise<void>; notify:Report; fail:Report; migrated:(destination:string, backup:string)=>void;
}) {
  const [dialog,setDialog] = useState<'menu'|'delete'|'move'|null>(null);
  const [to,setTo] = useState('');
  const [preview,setPreview] = useState<Preview | null>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const writable = members.filter(item => item.deletable !== false && !item.read_only && !item.undeletable);
  const wsl = members[0]?.wsl || '';
  const movable = !!cwd && members.length > 0 && members.every(item => item.agent === 'claude' &&
    !item.read_only && !item.gateway && (item.wsl || '') === wsl);
  if (!movable && !writable.length) return null;
  const destination = to.trim();
  const absolute = /^(?:\/|[a-z]:[\\/]|\\\\)/i.test(destination);
  const valid = movable && absolute && destination !== cwd;
  const note = {color:colors.muted,fontSize:13,lineHeight:20};
  const text = {color:colors.text,fontSize:14,lineHeight:21};
  const close = () => { setDialog(null); setTo(''); setPreview(null); setMessage(''); };
  const execute = async () => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (dialog === 'delete' && writable.length) {
        const out = await post('sessions/delete',{agent:members[0].agent,ids:writable.map(item=>item.id)}) as {
          deleted?:string[]; refused?:{error:string}[];
        };
        const missing = writable.filter(item=>!out.deleted?.includes(item.id));
        close();
        await reload();
        if (out.refused?.length || missing.length) fail(out.refused?.map(item=>item.error).join('，') || `${missing.length} 个会话未确认删除`);
        else notify(`已将 ${writable.length} 个会话移入回收站`);
      } else if (dialog === 'move' && valid) {
        const out = await post('sessions/relocate-claude', {from:cwd,to:destination,wsl,token:preview?.token || ''}) as Partial<Preview> & {backup?:string};
        if (out.backup) {
          close();
          migrated(out.to || destination,out.backup);
          await reload().catch(error=>fail(`迁移已完成，刷新失败。${String(error)}`));
        } else {
          if (!out.token || typeof out.sessions !== 'number' || typeof out.bytes !== 'number') throw new Error('迁移预览不完整，请重新预览。');
          setPreview({token:out.token,sessions:out.sessions,bytes:out.bytes,from:out.from || cwd,to:out.to || destination});
        }
      }
    } catch (error) {
      setPreview(null);
      setMessage(String(error));
      if (dialog === 'delete') fail(String(error));
    } finally { setBusy(false); }
  };
  const title = dialog === 'menu' ? '项目会话' : dialog === 'delete' ? `删除 ${writable.length} 个会话？` : preview ? '迁移预览' : '迁移 Claude Code 项目会话';
  const action = dialog === 'menu' ? undefined : dialog === 'delete' ? '确认删除全部' : preview ? '确认迁移' : '预览迁移';
  return <View>
    <Pressable accessibilityRole="button" accessibilityLabel="项目会话更多操作" onPress={()=>setDialog('menu')} style={{padding:12}}>
      <Text style={{color:colors.muted,fontSize:22}}>⋯</Text>
    </Pressable>
    {!!dialog && <SessionDialog colors={colors} title={title} busy={busy} close={close} action={action} confirm={execute}
      disabled={dialog === 'move' && !valid} danger={dialog === 'delete'}>
      {dialog === 'move' && <Text style={note}>原项目{wsl ? ` · WSL ${wsl}` : ''}</Text>}
      <Text selectable style={text}>{preview?.from || cwd || '未命名会话'}</Text>
      {dialog === 'menu' && <>
        {movable && <Pressable accessibilityRole="button" onPress={()=>setDialog('move')} style={{padding:13,borderRadius:9,backgroundColor:colors.pill}}>
          <Text style={text}>迁移项目会话</Text><Text style={note}>先预览迁移范围和目标路径</Text>
        </Pressable>}
        {!!writable.length && <Pressable accessibilityRole="button" onPress={()=>setDialog('delete')} style={{padding:13,borderRadius:9,backgroundColor:colors.red+'12'}}>
          <Text style={{...text,color:colors.red}}>删除全部会话</Text>
        </Pressable>}
      </>}
      {dialog === 'delete' && <Text style={note}>整个项目中可删除的会话将移入回收站，包括搜索隐藏的会话。{writable.length < members.length && `保留 ${members.length-writable.length} 个只读会话。`}</Text>}
      {dialog === 'move' && <>
        <Text style={note}>目标项目绝对路径</Text>
        <TextInput accessibilityLabel="新的项目绝对路径" editable={!busy} autoCapitalize="none" autoCorrect={false}
          value={to} placeholder="输入新目录的完整路径" placeholderTextColor={colors.muted}
          onChangeText={value=>{setTo(value);setPreview(null);setMessage('');}}
          style={{...text,backgroundColor:colors.pill,borderRadius:9,padding:12}}/>
        {!!destination && !valid && <Text style={{...note,color:colors.red}}>{destination === cwd ? '请选择与原项目不同的路径' : '请输入绝对路径'}</Text>}
        {preview && <View style={{backgroundColor:colors.purple+'12',padding:12,gap:6,borderRadius:10}}>
          <Text style={{...text,color:colors.purple,fontWeight:'600'}}>将迁移 {preview.sessions} 个会话 · {formatBytes(preview.bytes)}</Text>
          <Text selectable style={text}>迁移至 {preview.to}</Text>
          <Text style={note}>保留原始文件和恢复清单，历史消息内容不变。</Text>
        </View>}
        <Text style={note}>迁移整个项目，包括搜索隐藏的会话。请先关闭该项目的 Claude Code 和编辑器会话。已有的目标会话不会被覆盖。</Text>
      </>}
      {!!message && <Text selectable accessibilityRole="alert" style={{color:colors.red}}>{message}</Text>}
    </SessionDialog>}
  </View>;
}
