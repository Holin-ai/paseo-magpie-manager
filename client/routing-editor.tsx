import { useState } from 'react';
import { Pressable, Switch, Text, TextInput, View } from './ui';
import { flow, type Colors } from './controls';
import { memberChoices, modes, suggestId, updateDraft, type EditableGroup, type EditorCatalog } from './routing-draft';

type Props = {
  draft: EditableGroup; change: (group: EditableGroup) => void; catalog: EditorCatalog;
  colors: Colors; busy: boolean; editing: boolean; compact: boolean;
};
const pageSize = 6;
const toggle = (values: string[] = [], id: string) =>
  values.includes(id) ? values.filter(v => v !== id) : [...values, id];

export function RoutingEditor({ draft: g, change, catalog, colors: c, busy, editing, compact }: Props) {
  const [customId, setCustomId] = useState(editing);
  const [picker, setPicker] = useState(!g.members.length && !g.match?.length);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [advanced, setAdvanced] = useState(!!g.match?.length || !!g.unlists || !!g.accounts?.length);
  const patch = (fields: Partial<EditableGroup>) => change(updateDraft(g, fields));
  const choices = memberChoices(catalog);
  const byId = new Map(choices.map(m => [m.id, m]));
  const selected = new Set(g.members);
  // Keep existing nested references editable without offering them as new members.
  for (const group of catalog.groups ?? []) {
    const id = group.ref || `group/${group.id}`;
    if (selected.has(id) && !group.disabled) byId.set(id, { id, name: group.name, providerName: '路由组' });
  }
  const available = choices.filter(m => !selected.has(m.id));
  const matches = available.filter(m =>
    `${m.id} ${m.name ?? ''} ${m.providerName ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  const pages = Math.ceil(matches.length / pageSize);
  const current = Math.max(0, Math.min(page, pages - 1));
  const mode = modes.find(([id]) => id === g.routing) ?? modes[0];
  const text = { color: c.text, fontSize: 14 };
  const title = { ...text, fontWeight: '600' as const };
  const note = { color: c.muted, fontSize: 13, lineHeight: 19 };
  const input = { ...text, borderRadius: 8, minHeight: 42, paddingHorizontal: 11,
    paddingVertical: 9, backgroundColor: c.pill, minWidth: 0 };
  const section = { gap: 10, paddingTop: 14, borderTopWidth: 1, borderColor: c.line };
  const action = (label: string, run: () => void, color = c.purple, disabled = busy) => (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={run}
      style={({pressed}) => ({ justifyContent: 'center', minHeight: 36, paddingHorizontal: 5, opacity: disabled || pressed ? .45 : 1 })}>
      <Text style={{color, fontSize: 13, fontWeight: '600'}}>{label}</Text>
    </Pressable>
  );
  const move = (index: number, offset: number) => {
    const members = [...g.members];
    const to = index + offset;
    [members[index], members[to]] = [members[to], members[index]];
    patch({ members });
  };
  const add = (id: string) => {
    patch({ members: [...g.members, id] });
    setPicker(false);
    setQuery('');
    setPage(0);
  };
  const accounts = Object.entries(catalog.accounts ?? {}).filter(([, list]) => list.length);
  return <View style={{gap: 16, paddingVertical: 4}}>
    <View style={{ flexDirection: compact ? 'column' : 'row', gap: 12 }}>
      <View style={{ gap: 6, flex: compact ? undefined : 1, minWidth: 0 }}>
        <Text style={title}>路由组名称</Text>
        <TextInput accessibilityLabel="路由组名称" editable={!busy} value={g.name} style={input}
          placeholder="例如：日常开发" placeholderTextColor={c.muted}
          onChangeText={name => patch(customId ? { name } : { name, id: suggestId(name, catalog.groups ?? []) })}/>
      </View>
      <View style={{ gap: 6, flex: compact ? undefined : 1, minWidth: 0 }}>
        <Text style={title}>路由组 ID</Text>
        <View style={{ ...input, flexDirection: 'row', alignItems: 'center', paddingVertical: 0 }}>
          {!!g.id && <Text style={note}>group/</Text>}
          <TextInput accessibilityLabel="路由组 ID" value={g.id} editable={!busy && !editing}
            autoCapitalize="none" autoCorrect={false} maxLength={160} placeholder="根据名称生成" placeholderTextColor={c.muted}
            style={{ ...text, flex: 1, padding: 0, minWidth: 0, minHeight: 40 }}
            onChangeText={id => { setCustomId(true); patch({id: id.toLowerCase().trim()}); }}
            onBlur={() => {
              if (!g.id && !editing) { setCustomId(false); patch({id: suggestId(g.name, catalog.groups ?? [])}); }
            }}/>
        </View>
      </View>
    </View>
    <View style={section}>
      <Text style={title}>路由策略</Text>
      <View style={{ ...flow, gap: 6 }}>
        {modes.map(([id, label]) => {
          const active = mode[0] === id;
          return <Pressable key={id} accessibilityRole="radio" accessibilityState={{checked: active}}
            disabled={busy} onPress={() => patch({routing: id})}
            style={({pressed}) => ({ flexBasis: compact ? '30%' : '14%', flexGrow: 1, alignItems: 'center',
              justifyContent: 'center', minHeight: 38, padding: 4, borderRadius: 8, borderWidth: 1,
              borderColor: active ? c.purple : c.line, backgroundColor: active ? c.purple+'18' : c.card,
              opacity: pressed ? .6 : 1 })}>
            <Text style={{ color: active ? c.purple : c.text, fontSize: 13, fontWeight: active ? '600' : '400' }}>{label}</Text>
          </Pressable>;
        })}
      </View>
      <Text style={note}>{mode[2]}</Text>
    </View>
    <View style={{...section, paddingTop: 6}}>
      <View style={flow}>
        <Text style={{...title, flex: 1}}>成员模型</Text>
        {(picker || available.length > 0) && action(picker ? '收起模型目录' : '＋ 添加模型', () => setPicker(!picker))}
      </View>
      {picker && <View style={{gap: 4, borderRadius: 10, borderColor: c.line, borderWidth: 1, padding: 8}}>
        {(available.length > pageSize || !!query) && <TextInput accessibilityLabel="搜索路由成员"
          editable={!busy} style={input} value={query} placeholder="搜索模型或供应商" placeholderTextColor={c.muted}
          onChangeText={v => { setPage(0); setQuery(v); }}/>}
        {!matches.length && <Text style={{ ...note, padding: 6 }}>{!choices.length
          ? '目录暂无模型，请先在供应商中配置模型。' : available.length ? '没有匹配的模型' : '已添加全部可用成员'}</Text>}
        {matches.slice(current * pageSize, (current + 1) * pageSize).map(m =>
          <Pressable key={m.id} accessibilityRole="button" accessibilityLabel={m.id} disabled={busy}
            onPress={() => add(m.id)} style={({pressed}) => ({ ...flow, flexWrap: 'nowrap',
              paddingVertical: 7, paddingHorizontal: 6, borderRadius: 7, backgroundColor: pressed ? c.pill : c.card })}>
            <View style={{flex: 1, minWidth: 0, gap: 3}}>
              <Text style={text}>{m.name || m.id}</Text>
              <Text style={note}>{m.providerName || m.id.split('/')[0]}{m.context ? ` · ${Math.round(m.context/1000)}K` : ''}</Text>
            </View>
            <Text style={{color: c.purple, fontSize: 20}}>＋</Text>
          </Pressable>)}
        {pages > 1 && <View style={{ ...flow, justifyContent: 'space-between' }}>
          {action('上一页', () => setPage(current - 1), c.purple, busy || current === 0)}
          <Text style={note}>{current+1} / {pages}</Text>
          {action('下一页', () => setPage(current + 1), c.purple, busy || current === pages-1)}
        </View>}
      </View>}
      {g.members.map((id, index) => {
        const model = byId.get(id);
        const off = g.off?.includes(id) ?? false;
        const weight = g.weights?.[id] ?? 1;
        return <View key={id} style={{ borderRadius: 10, borderColor: c.line, borderWidth: 1, padding: 10, gap: 6 }}>
          <View style={{...flow, flexWrap: 'nowrap'}}>
            <View style={{flex: 1, minWidth: 0, gap: 3}}>
              <Text style={{ ...title, color: off ? c.muted : c.text }}>{model?.name || id}</Text>
              <Text selectable style={note}>{model ? model.providerName || id.split('/')[0] : '成员不可用'}</Text>
            </View>
            <Switch accessibilityLabel={`${off ? '启用' : '停用'} ${id}`} disabled={busy} value={!off}
              onValueChange={() => patch({off: toggle(g.off, id)})}/>
          </View>
          <View style={{...flow, gap: 4}}>
            {g.members.length > 1 && <>
              {action('上移', () => move(index, -1), c.text, busy || index === 0)}
              {action('下移', () => move(index, 1), c.text, busy || index === g.members.length - 1)}
            </>}
            {g.routing === 'weight' && !off && <>
              <Text style={note}>分配权重</Text>
              <TextInput accessibilityLabel={`成员权重 ${id}`} keyboardType="numeric" editable={!busy}
                value={weight ? String(weight) : ''} style={{...input, width: 66, minHeight: 36}}
                onChangeText={v => {
                  if (/^\d*$/.test(v) && Number.isSafeInteger(Number(v))) patch({weights: {...g.weights, [id]: Number(v)}});
                }}/>
            </>}
            {g.routing === 'manual' && !off && action(g.pick === id ? '● 当前指定成员' : '指定此成员', () => patch({pick: id}))}
            {model?.canFast && action(g.fast?.includes(id) ? '快速模式' : '标准速度', () => patch({fast: toggle(g.fast, id)}))}
            <View style={{marginLeft: 'auto'}}>{action('移除', () => {
              patch({ members: g.members.filter(m => m !== id) });
              if (g.members.length === 1) setPicker(true);
            }, c.red)}</View>
          </View>
        </View>;
      })}
    </View>
    <View style={{...section, paddingTop: 4}}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: advanced }} disabled={busy}
        onPress={() => setAdvanced(!advanced)} style={{ ...flow, minHeight: 40 }}>
        <Text style={{ ...title, flex: 1 }}>高级选项</Text>
        <Text style={{color: c.muted, fontSize: 18}}>{advanced ? '−' : '＋'}</Text>
      </Pressable>
      {advanced && <>
        <Text style={title}>模式匹配</Text>
        <Text style={note}>每行一个规则，支持 provider/* 和 re: 正则。匹配的模型自动加入。</Text>
        <TextInput accessibilityLabel="路由匹配模式" editable={!busy} multiline autoCapitalize="none"
          value={(g.match ?? []).join('\n')} onChangeText={v => patch({match: v.split('\n')})}
          placeholder="例如 openrouter/*:free 或 re:…" placeholderTextColor={c.muted}
          style={{...input, minHeight: 76, textAlignVertical: 'top'}}/>
        {accounts.length > 0 && <Text style={title}>账号限制</Text>}
        {accounts.map(([provider, list]) => <View key={provider} style={flow}>
          <Text style={note}>{provider}</Text>
          {action('任一账号', () => patch({accounts: g.accounts?.filter(id => !list.some(a => a.id === id))}))}
          {list.map(a => <View key={a.id}>{action(`${g.accounts?.includes(a.id) ? '✓ ' : ''}${a.name}`,
            () => patch({accounts: toggle(g.accounts, a.id)}))}</View>)}
        </View>)}
        <View style={flow}>
          <Text style={{ ...text, flex: 1 }}>模型列表中只显示本组</Text>
          <Switch accessibilityLabel="只列出本组" disabled={busy} value={!!g.unlists} onValueChange={unlists => patch({unlists})}/>
        </View>
      </>}
    </View>
  </View>;
}
