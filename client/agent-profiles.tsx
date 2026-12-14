import { Icon } from '@getpaseo/plugin/client/ui';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { flow, heading, surface, type Colors } from './controls';
import { profilePreview, type State } from './panel-data';

const layers = { svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5"/></svg>' };
type ProfileAction = 'save' | 'use';
type ProfileResult = { missing?: string[]; problems?: unknown[] };

export function AgentProfiles({state, colors, compact, busy, change}: {
  state: State; colors: Colors; compact: boolean; busy: boolean;
  change: (action: ProfileAction, name: string) => Promise<ProfileResult | undefined>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [notice, setNotice] = useState<{ text: string; warning?: boolean } | null>(null);
  const name = draft?.trim() ?? '';
  const duplicate = state.profiles.some(profile => profile.name === name);
  const preview = state.profiles.find(profile => profile.name === selected);
  const rows = preview ? profilePreview(preview, state.agents) : [];
  const note = { color: colors.muted, fontSize: 13, lineHeight: 19 };
  const title = { color: colors.text, fontSize: 14, fontWeight: '600' as const };
  const open = (draft: string | null = null, selected: string | null = null) => {
    setDraft(draft);
    setSelected(selected);
    setOverwrite(false);
    setNotice(null);
  };
  const submit = async (action: ProfileAction, target: string) => {
    if (!target || busy) return;
    if (action === 'save' && duplicate && !overwrite) {
      setOverwrite(true);
      return;
    }
    setNotice(null);
    try {
      const library = await change(action, target);
      open();
      const issues = (library?.missing?.length ?? 0) + (library?.problems?.length ?? 0);
      const message = `${action === 'save' ? '已保存' : '已应用'}「${target}」`;
      setNotice(issues ? { text: `${message}，部分资源未分发，请检查资源库。`, warning: true } : { text: message });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : String(error), warning: true });
    }
  };
  const button = (label: string, press: () => void, accent = false, disabled = false, danger = false) => {
    const color = danger ? colors.red : accent ? colors.purple : colors.text;
    return <Pressable accessibilityRole="button" disabled={busy || disabled} onPress={press}
      style={{ minHeight: 40, paddingHorizontal: 13, borderRadius: 9, justifyContent: 'center',
        backgroundColor: danger || accent ? color + '18' : colors.pill, opacity: busy || disabled ? .5 : 1 }}>
      <Text style={{ ...title, color, fontSize: 13 }}>{label}</Text>
    </Pressable>;
  };
  const hint = state.profiles.length ? '选择方案查看详情，确认后切换。' : '保存模型设置和资源分发选择，随时切回。';
  const divider = { borderTopWidth: 1, borderColor: colors.line, paddingTop: 12, gap: 10 };
  return <View style={surface(colors)}>
    <View style={{ ...flow, flexWrap: 'nowrap' }}>
      <Icon icon={layers} color={colors.purple} size={20}/>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={heading(colors)}>配置方案</Text>
        {!compact && draft === null && <Text style={note}>{hint}</Text>}
      </View>
      {draft === null && button('＋ 保存当前', () => open(''), true)}
    </View>
    {compact && draft === null && <Text style={note}>{hint}</Text>}
    {draft !== null ? <View style={{ gap: 10 }}>
      <Text style={note}>将各 Agent 的当前设置、模型列表和资源库分发选择保存为方案。</Text>
      <TextInput accessibilityLabel="方案名称" placeholder="方案名称，如日常开发" placeholderTextColor={colors.muted}
        autoFocus editable={!busy} value={draft} onChangeText={value => open(value)}
        onSubmitEditing={() => { if (!overwrite) void submit('save', name); }}
        style={{ minHeight: 44, backgroundColor: colors.pill, color: colors.text, fontSize: 14, padding: 10, borderRadius: 9 }}/>
      {duplicate && <Text style={{ ...note, color: colors.red }}>{overwrite ? `覆盖后将无法恢复「${name}」的原配置。` : '已有同名方案。换个名称可保留原方案。'}</Text>}
      <View style={{ ...flow, justifyContent: 'flex-end' }}>
        {button('取消', () => open())}
        {button(duplicate ? overwrite ? '确认覆盖' : '覆盖原方案' : '保存方案', () => void submit('save', name), true, !name, duplicate)}
      </View>
    </View> : !!state.profiles.length && <View style={flow}>
      {state.profiles.map(profile => {
        const expanded = preview === profile;
        const color = profile.inUse || expanded ? colors.purple : colors.text;
        return <Pressable key={profile.name} accessibilityRole="button" accessibilityState={{ expanded }}
          accessibilityLabel={`查看方案 ${profile.name}${profile.inUse ? ' 使用中' : ''}`} disabled={busy}
          onPress={() => open(null, expanded ? null : profile.name)}
          style={{ ...flow, flexWrap: 'nowrap', maxWidth: '100%', minHeight: 40, paddingHorizontal: 12, borderRadius: 10,
            borderWidth: 1, borderColor: expanded ? colors.purple : 'transparent', backgroundColor: profile.inUse ? colors.purple + '18' : colors.pill }}>
          <Text numberOfLines={1} style={{ ...title, color, flexShrink: 1 }}>{profile.name}</Text>
          {profile.inUse && <Text style={{ color, fontSize: 12 }}>✓ 使用中</Text>}
        </Pressable>;
      })}
    </View>}
    {preview && <View style={divider}>
      <Text style={title}>{preview.name}</Text>
      {rows.length ? rows.map(row => <View key={row.label} style={{ ...flow, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <Text style={{ ...note, width: 86 }}>{row.label}</Text>
        <Text selectable style={{ ...note, color: colors.text, flex: 1 }}>{row.detail}</Text>
      </View>) : <Text style={note}>暂无可预览的配置明细。</Text>}
      {!preview.inUse && <Text style={note}>将替换对应的 Agent 设置{preview.library ? '和资源分发选择' : ''}。</Text>}
      <View style={{ ...flow, justifyContent: 'flex-end' }}>
        {button('收起', () => open())}
        {!preview.inUse && button('应用方案', () => void submit('use', preview.name), true)}
      </View>
    </View>}
    {notice && <Text accessibilityLiveRegion="polite" selectable style={{ ...note, color: notice.warning ? colors.red : colors.muted }}>{notice.text}</Text>}
  </View>;
}
