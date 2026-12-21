import { useState } from 'react';
import { KeyboardAvoidingView, Platform, useWindowDimensions } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Icon } from '@getpaseo/plugin/client/ui';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from './ui';
import { flow, heading, surface, type Colors } from './controls';
import { RoutingEditor } from './routing-editor';
import { draftIssue, editDraft, modes, type EditableGroup, type EditorCatalog } from './routing-draft';

const layers = { svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5"/></svg>' };
type Props = {
  colors: Colors;
  busy: boolean;
  revision: number;
  read: (path: string) => Promise<unknown>;
  change: (action: 'save' | 'delete', body: unknown) => Promise<void>;
};
type Dialog = { action: 'save' | 'delete'; group: EditableGroup; originalId?: string };

export function RoutingGroups({ colors: c, busy, revision, read, change }: Props) {
  const { width } = useWindowDimensions();
  const compact = width < 620;
  const [listOpen, setListOpen] = useState(false);
  const { data, error, refetch } = useQuery({
    queryKey: ['magpie-ts', 'groups', revision],
    queryFn: async () => await read('groups') as EditorCatalog,
    retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  const groups = data?.groups ?? [];
  const [expanded, setExpanded] = useState<string | null>(null);
  const collapse = () => { setListOpen(false); setExpanded(null); };
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [message, setMessage] = useState('');
  const issue = dialog?.action === 'save' ? draftIssue(dialog.group, groups, dialog.originalId) : '';
  const open = (next: Dialog | null) => { setMessage(''); setDialog(next); };
  const close = () => { if (!busy) open(null); };
  const submit = async () => {
    if (!dialog || busy || !data || issue) return;
    const { action, group, originalId } = dialog;
    const match = [...new Set(group.match?.map(v => v.trim()).filter(Boolean))];
    try {
      await change(action, action === 'delete' ? { id: group.id } : { ...group, match, name: group.name.trim(), from: originalId });
      collapse();
      open(null);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };
  const note = { color: c.muted, fontSize: 13, lineHeight: 19 };
  const button = (label: string, press: () => void, color = c.text, disabled = busy) => (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={press}
      style={({ pressed }) => ({
        minHeight: 40, justifyContent: 'center', borderRadius: 9, paddingHorizontal: 13,
        backgroundColor: color === c.text ? c.pill : color + '18', opacity: disabled || pressed ? .5 : 1,
      })}>
      <Text style={{ color, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
  const deleting = dialog?.action === 'delete';
  const title = deleting ? '删除路由组' : dialog?.originalId ? '编辑路由组' : '添加路由组';
  return <View style={{ ...surface(c), gap: 0, paddingTop: 0, paddingBottom: listOpen ? 8 : 0 }}>
    <View style={{ ...flow, flexWrap: 'nowrap' }}>
      <Pressable accessibilityRole="button" accessibilityLabel="路由组" accessibilityState={{ expanded: listOpen }} aria-expanded={listOpen}
        onPress={() => listOpen ? collapse() : setListOpen(true)}
        style={({ pressed }) => ({ ...flow, flexWrap: 'nowrap', flex: 1, minHeight: 52, opacity: pressed ? .6 : 1 })}>
        <Icon icon={layers} color={c.purple} size={20}/>
        <Text style={{ ...heading(c), flexShrink: 1 }}>路由组</Text>
        <Text style={{ color: c.muted, fontSize: 20 }}>{listOpen ? '⌄' : '›'}</Text>
      </Pressable>
      {button('＋ 添加路由组', () => open({
        action: 'save', group: { id: '', name: '', members: [], routing: 'order' },
      }), c.purple, busy || !data)}
    </View>
    {listOpen && (error ? <View style={flow}>
      <Text accessibilityRole="alert" style={{ ...note, flex: 1, color: c.red }}>{error.message}</Text>
      {button('重试', () => void refetch())}
    </View> : !data ? <ActivityIndicator color={c.purple}/> :
      !groups.length && <Text style={{ ...note, paddingBottom: 6 }}>暂无路由组</Text>)}
    {listOpen && groups.map(group => {
      const show = expanded === group.id;
      const ref = group.ref || `group/${group.id}`;
      return <View key={group.id} style={{ borderTopWidth: 1, borderColor: c.line }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: show }}
          accessibilityLabel={`${group.name || group.id} · ${ref}`} disabled={busy}
          onPress={() => setExpanded(show ? null : group.id)}
          style={({pressed}) => ({ ...flow, flexWrap: 'nowrap', minHeight: 44, opacity: pressed ? .6 : 1 })}>
          <Text numberOfLines={1} style={{ color: c.text, flex: 1, fontSize: 14, fontWeight: '600' }}>{group.name || group.id}</Text>
          {group.disabled && <Text style={note}>已停用</Text>}
          {!show && <Text numberOfLines={1} style={{ ...note, maxWidth: '42%' }}>{ref}</Text>}
          <Text style={{ color: c.muted, fontSize: 20, width: 16, textAlign: 'center' }}>{show ? '⌄' : '›'}</Text>
        </Pressable>
        {show && <View style={{ ...flow, paddingBottom: 10 }}>
          <View style={{ flexGrow: 1, flexBasis: 180, minWidth: 0, gap: 4 }}>
            <Text selectable style={note}>{ref} · <Text>{modes.find(([id]) => id === group.routing)?.[1] ?? '智能'}</Text></Text>
            {!!group.members.length && <Text selectable style={note}>{group.members.join(' · ')}</Text>}
          </View>
          {!group.auto && <View style={flow}>
            {button('编辑', () => open({ action: 'save', group: editDraft(group), originalId: group.id }))}
            {button('删除', () => open({ action: 'delete', group }), c.red)}
          </View>}
        </View>}
      </View>;
    })}
    {dialog && <Modal visible transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, padding: compact ? 8 : 20, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,.45)' }}>
        <View style={{ ...surface(c), padding: 0, gap: 0, overflow: 'hidden', maxWidth: deleting ? 440 : 720,
          width: '100%', maxHeight: compact ? '96%' : '92%', alignSelf: 'center' }}>
          <View style={{ ...flow, paddingHorizontal: compact ? 14 : 22, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line }}>
            <Text style={{ ...heading(c), fontSize: 17, flex: 1 }}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="关闭路由编辑窗口" disabled={busy}
              onPress={close} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: c.text, fontSize: 24 }}>×</Text>
            </Pressable>
          </View>
          <ScrollView style={{ flexShrink: 1, flexGrow: 0 }} keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: compact ? 14 : 22 }}>
            {deleting ? <View style={{ gap: 8 }}>
              <Text style={{ color: c.text }}>删除路由组 {dialog.group.name || dialog.group.id}？</Text>
              <Text style={note}>引用此组的 Agent 配置会受影响。</Text>
            </View> : <RoutingEditor draft={dialog.group} catalog={data ?? {}} colors={c} busy={busy} compact={compact} editing={!!dialog.originalId}
              change={group => open({ ...dialog, group })}/>}
          </ScrollView>
          <View style={{ paddingHorizontal: compact ? 14 : 22, paddingVertical: 12, borderTopWidth: 1, borderColor: c.line, gap: 8 }}>
            {!!message && <Text accessibilityRole="alert" style={{ color: c.red }}>{message}</Text>}
            {!!issue && (!!dialog.group.name || dialog.group.members.length > 0) &&
              <Text accessibilityLiveRegion="polite" style={note}>{issue}</Text>}
            <View style={{ ...flow, justifyContent: 'flex-end' }}>
              {button('取消', close)}
              {button(deleting ? '确认删除路由组' : busy ? '保存中…' : '保存路由组', submit, deleting ? c.red : c.purple, busy || !data || !!issue)}
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>}
  </View>;
}
