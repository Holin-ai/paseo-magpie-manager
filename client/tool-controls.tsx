import type { ReactNode } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { flow, heading, surface, type Colors } from './controls';
import { ProviderIcon } from './provider-icon';

export const toolNote = (colors: Colors) => ({color: colors.muted, fontSize: 14, lineHeight: 22});

export function ToolCard({name, description, icon, children, colors, iconBackground = colors.pill}: {
  name: string; description: string; icon: ReactNode; children: ReactNode; colors: Colors; iconBackground?: string;
}) {
  return <View style={surface(colors)}>
    <View style={flow}>
      <View style={{padding: 8, borderRadius: 10, backgroundColor: iconBackground}}>{icon}</View>
      <Text style={heading(colors)}>{name}</Text>
    </View>
    <Text style={toolNote(colors)}>{description}</Text>
    {children}
  </View>;
}

export function ToolButton({title, colors, onPress, disabled, link}: {
  title: string; colors: Colors; onPress: () => void; disabled?: boolean; link?: boolean;
}) {
  return <Pressable accessibilityRole={link ? 'link' : 'button'} disabled={disabled} onPress={onPress}
    style={{paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 9, borderWidth: 1, borderColor: colors.line, opacity: disabled ? .5 : 1}}>
    <Text style={{color: link ? colors.purple : colors.text, fontSize: 14}}>{title}</Text>
  </Pressable>;
}

const toolAgents = [
  { id: 'claude', name: 'Claude Code', icon: 'claudecode-color' },
  { id: 'codex', name: 'Codex', icon: 'codex-color' },
  { id: 'pi', name: 'Pi', icon: 'pi' },
] as const;

export function ToolAgentSwitches({name, colors, agents, busy, onToggle}: {
  name: string; colors: Colors; agents: {agent: string; on: boolean | null; blocked?: string}[]; busy: boolean;
  onToggle: (agent: typeof toolAgents[number]['id'], on: boolean) => void;
}) {
  return <View style={{gap: 12}}>
    <View style={{...flow, justifyContent: 'space-between'}}>
      <Text style={toolNote(colors)}>AGENT</Text>
      <Text style={toolNote(colors)}>切换后需重启对应 Agent</Text>
    </View>
    <View style={{...surface(colors), padding: 0, gap: 0}}>
      {toolAgents.map(({id, name: agentName, icon}, index) => {
        const state = agents.find(item => item.agent === id);
        return <View key={id} style={{flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12, minHeight: 68, borderTopWidth: index ? 1 : 0, borderColor: colors.line}}>
          <ProviderIcon icon={icon} name={agentName} color={colors.text}/>
          <View style={{flex: 1, gap: 4}}>
            <Text style={{color: colors.text, fontSize: 15, fontWeight: '600'}}>{agentName}</Text>
            {!!state?.blocked && <Text style={toolNote(colors)}>{state.blocked}</Text>}
          </View>
          <Switch accessibilityLabel={`${name} ${agentName}`} value={state?.on === true}
            disabled={busy || !state || state.on === null || !!state.blocked} onValueChange={on => onToggle(id, on)}/>
        </View>;
      })}
    </View>
  </View>;
}
