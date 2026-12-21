// Magpie's state is the source of truth. The preferred order is only a
// presentation hint and never adds an Agent that Magpie did not return.
export const preferredAgents = ['pi', 'claude', 'codex'];
export const isAgent = (id: string) => {
  const value = id.trim().toLowerCase();
  return !!value && value !== 'paseo' && value !== 'magpie';
};
export const agentLabels: Record<string,string> = { pi:'Pi', codex:'Codex', claude:'Claude Code' };
export type Option = { value: string; label?: string; note?: string; group?: string; ref?: string };
export type Field = { key: string; label: string; value: string; options: Option[]; gone?: string; unserved?: (Option & {why: string; pick?: boolean})[] };
export type Agent = { id: string; name: string; icon?: string; wired?: boolean; path: string; fields: Field[];
  // Agent-specific resource capabilities returned by Magpie's library view.
  skills?: string; mcp?: string; projectHooks?: boolean; projectSubagents?: boolean;
  hook?: boolean; subagent?: boolean; [key: string]: unknown;
};
export type Profile = {
  name: string;
  inUse?: boolean;
  agents?: { id: string; fields?: { key: string; value?: string; hidden?: boolean }[] }[];
  library?: { servers?: number; skills?: number; instructions?: boolean };
};
export type State = { agents: Agent[]; profiles: Profile[] };
type WireState = {
  agents?: ({ id: string; name?: string; icon?: string; wired?: boolean; path: string; cliMissing?: boolean;
    [key: string]: unknown; fields?: (Omit<Field,'options'> & { list?: number; options?: Option[] })[] })[];
  profiles?: State['profiles']; optionLists?: number[][]; options?: Option[];
};

export function normalizeState(data: WireState): State {
  const agents = (data.agents ?? []).filter(agent => isAgent(agent.id) && !agent.cliMissing).map(agent => {
    const name = typeof agent.name === 'string' && agent.name ? agent.name : agentLabels[agent.id] || agent.id;
    return ({ ...agent, name,
    fields: (agent.fields ?? []).map(field => {
      const indices = data.optionLists?.[(field.list ?? 0) - 1] ?? [];
      const options = field.options ?? indices.map(index => data.options?.[index]);
      return { ...field, options: options.filter((option): option is Option => typeof option?.value === 'string') };
    }),
  } as Agent);
  });
  return { agents, profiles: data.profiles ?? [] };
}

export function profilePreview(profile: Profile, agents: Agent[]) {
  const rows = agents.flatMap(agent => {
    const fields = profile.agents?.find(saved => saved.id === agent.id)?.fields;
    const value = (key: string) => fields?.find(field => field.key === key && !field.hidden)?.value;
    const model = value('model');
    const effort = value('effort');
    const detail = [model, effort && `思考等级 ${effort}`].filter(Boolean).join(' · ');
    return detail ? [{ label: agent.name, detail }] : [];
  });
  if (profile.library) {
    const { skills, servers, instructions } = profile.library;
    const items = [skills && `${skills} 个技能`, servers && `${servers} 个 MCP 服务`, instructions && '指令'];
    rows.push({ label: '资源库', detail: items.filter(Boolean).join(' · ') || '未启用资源' });
  }
  return rows;
}

// Match the capabilities returned by Magpie for this installation.
export function libraryAgents<T extends {id:string; name:string}>(agents:T[]) {
  const seen = new Set<string>();
  return agents.filter(a => isAgent(a.id) && !seen.has(a.id) && (seen.add(a.id), true));
}

export function skillAgents<T extends {id:string; name:string; skills?:string}>(agents:T[]) {
  return libraryAgents(agents).filter(a=>!!a.skills);
}

export function changeTargets(original: string[], updated: string[], allowed: string[]) {
  return [...new Set([...original.filter(id => !allowed.includes(id)), ...updated.filter(id => allowed.includes(id))])];
}

export function sessionAgents(agents: Agent[]) {
  const seen = new Set<string>();
  return agents.filter(agent => isAgent(agent.id) && !seen.has(agent.id) && (seen.add(agent.id), true));
}

export function carryTargets<T extends { agent: string; convert?: boolean; command?: string }>(
  source: string, targets: T[] | null | undefined, installed: Agent[],
) {
  return installed.flatMap(agent => {
    const target = targets?.find(item => item.agent === agent.id && (item.convert || item.command?.trim()));
    return target && agent.id !== source ? [{ ...target, name: agent.name, icon: agent.icon }] : [];
  });
}

export const optionId = (option: Option) => option.ref || option.value;
export const isModel = (field: Field) => field.key === 'model' || field.key.endsWith('_model') || field.options.some(option => option.ref || option.group);
