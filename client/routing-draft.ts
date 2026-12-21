export type EditableGroup = {
  id: string; name: string; members: string[]; routing?: string;
  pick?: string; off?: string[]; fast?: string[]; weights?: Record<string, number>;
  accounts?: string[]; match?: string[]; unlists?: boolean; [key: string]: unknown;
};
type Model = { id: string; name?: string; providerName?: string; context?: number; canFast?: boolean };
export type GroupRow = EditableGroup & {
  holds?: string[]; auto?: boolean; ref?: string; disabled?: boolean; configuredMembers?: string[];
};
export type EditorCatalog = {
  models?: Model[]; groups?: GroupRow[];
  accounts?: Record<string, { id: string; name: string; plan?: string }[]>;
};
export const modes = [
  ['order', '按顺序', '从上到下尝试，失败后切换到下一位。'],
  ['rotate', '轮转', '轮流让每个成员优先处理请求。'],
  ['usage', '最低用量', '优先选择累计用量最低的成员。'],
  ['weight', '按权重', '权重越大，优先选中的概率越高。'],
  ['fast', '速度优先', '优先选择历史平均响应时间较短的成员。'],
  ['manual', '手动', '只使用指定成员，不自动切换。'],
] as const;

export function suggestId(name: string, groups: GroupRow[]) {
  if (!name.trim()) return '';
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64).replace(/^-|-$/g, '') || 'route';
  const ids = new Set(groups.map(g => g.id));
  let id = base;
  for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
  return id;
}

export function editDraft(row: GroupRow): EditableGroup {
  const { configuredMembers, ref, holds, auto, from, ...draft } = row;
  return { ...draft, members: configuredMembers ?? row.members, routing: row.routing || 'order' };
}

export function memberChoices(catalog: EditorCatalog): Model[] {
  return (catalog.models ?? []).filter(model => !model.id.startsWith('group/'));
}

export function updateDraft(draft: EditableGroup, patch: Partial<EditableGroup>): EditableGroup {
  const next = { ...draft, ...patch };
  const removed = draft.members.filter(id => !next.members.includes(id));
  if (removed.length) {
    next.off = next.off?.filter(id => !removed.includes(id));
    next.fast = next.fast?.filter(id => !removed.includes(id));
    next.weights = { ...next.weights };
    for (const id of removed) delete next.weights[id];
  }
  const active = next.members.filter(id => !next.off?.includes(id));
  if (next.pick && (removed.includes(next.pick) || next.off?.includes(next.pick))) delete next.pick;
  if (next.routing === 'manual' && !next.pick) next.pick = active[0];
  return next;
}

export function draftIssue(g: EditableGroup, groups: GroupRow[], originalId?: string) {
  if (!g.name.trim()) return '请填写路由组名称';
  if (!/^[a-z0-9][a-z0-9._-]{0,159}$/.test(g.id)) return 'ID 须以小写字母或数字开头，仅支持小写字母、数字、点、短横线和下划线';
  if (groups.some(row => row.id === g.id && row.id !== originalId)) return '此 ID 已存在，请使用另一个 ID';
  if (g.members.includes(`group/${g.id}`) ||
      groups.some(row => row.holds?.includes(g.id) && g.members.includes(`group/${row.id}`))) return '路由组不能循环引用';
  const active = g.members.filter(id => !g.off?.includes(id));
  const hasPatterns = g.match?.some(pattern => pattern.trim());
  if (!active.length && !hasPatterns) return g.members.length ? '请至少启用一个成员' : '请添加成员或填写匹配规则';
  if (g.routing === 'manual' && (!g.pick || (!active.includes(g.pick) && !hasPatterns))) return '请选择一个已启用的成员';
  if (g.routing === 'weight' && active.some(id => {
    const n = g.weights?.[id] ?? 1;
    return !Number.isSafeInteger(n) || n < 1;
  })) return '权重必须为正整数';
  return '';
}
