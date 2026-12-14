import { useEffect, useRef, useState } from 'react';
import { openExternalUrl, useRpc } from '@getpaseo/plugin/client';
import { Icon } from '@getpaseo/plugin/client/ui';
import { ActivityIndicator, Text, View } from 'react-native';
import { contextTools, type ContextToolRequest, type ContextToolStatus } from '../shared/contracts';
import { flow, type Colors } from './controls';
import { ToolAgentSwitches, ToolButton, ToolCard, toolNote } from './tool-controls';

export const contextToolNames = ['billion-context', 'context-mode'] as const;
const projects = {
  'billion-context': {
    url: 'https://github.com/ranxianglei/billion-context',
    description: '压缩长会话中的历史消息，为后续对话留出更多上下文空间。',
    icon: 'M12 2v7m-3-3 3 3 3-3M4 12h16M12 22v-7m-3 3 3-3 3 3',
  },
  'context-mode': {
    url: 'https://github.com/mksglu/context-mode',
    description: '在本地保存并检索工具输出，让 Agent 只读取需要的片段。',
    icon: 'M3 4h18v12H3zM12 12v10m-3-3 3 3 3-3',
  },
};

type ToolAction = {action: 'status' | 'install'} | Omit<Extract<ContextToolRequest, {action: 'toggle'}>, 'tool'>;

export function ContextToolPage({tool, colors}: {tool: ContextToolRequest['tool']; colors: Colors}) {
  const rpc = useRpc(contextTools);
  const [status, setStatus] = useState<ContextToolStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const project = projects[tool];

  const run = async (action: ToolAction) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try { setStatus(await rpc({tool, ...action})); }
    catch { setError('操作未完成，请重新检测主机状态。'); }
    finally { locked.current = false; setBusy(false); }
  };

  useEffect(() => { void run({action: 'status'}); }, [tool]);

  return <View style={{gap: 18}}>
    <ToolCard name={status?.version ? `${tool} ${status.version}` : tool} colors={colors}
      description={project.description} icon={<Icon size={22} color={colors.text}
        icon={{svg: `<svg viewBox="0 0 24 24"><path d="${project.icon}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`}}/>}>
      <Text style={toolNote(colors)}>{status?.version ? '已安装在 Paseo 主机' : status ? '主机上未检测到可用版本' : busy ? '正在读取主机状态' : '主机状态未确认'}</Text>
      {tool === 'billion-context' && status?.version && <Text style={toolNote(colors)}>Codex 开关管理 MCP 工具接入。模型流量压缩需通过 bili 启动器运行 Codex。</Text>}
      {tool === 'context-mode' && <Text style={toolNote(colors)}>运行 context-mode 的 Agent 需要 Node.js 24.15 或更新版本。</Text>}
      <View style={flow}>
        {!!status && !status.version && <ToolButton title={`安装 ${tool}`} colors={colors} disabled={busy} onPress={() => void run({action: 'install'})}/>}
        <ToolButton title={`获取 ${tool} ↗`} colors={colors} link onPress={() => {
          setError('');
          void openExternalUrl(project.url).catch(() => setError(`无法打开 GitHub。${project.url}`));
        }}/>
        <ToolButton title="重新检测" colors={colors} disabled={busy} onPress={() => void run({action: 'status'})}/>
        {busy && <ActivityIndicator color={colors.green}/>}
      </View>
      {!!(error || status?.message) && <Text accessibilityRole="alert" selectable style={{color: colors.red}}>{error || status?.message}</Text>}
    </ToolCard>
    <ToolAgentSwitches name={tool} colors={colors} busy={busy || !status?.version} agents={status?.agents ?? []}
      onToggle={(agent, on) => void run({action: 'toggle', agent, on})}/>
  </View>;
}
