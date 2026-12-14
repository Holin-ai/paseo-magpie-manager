import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { openExternalUrl, useRpc } from '@getpaseo/plugin/client';
import { officialApi } from '../shared/contracts';
import { flow, type Colors } from './controls';
import { ProviderIcon } from './provider-icon';
import { ToolAgentSwitches, ToolButton, ToolCard, toolNote } from './tool-controls';

type RTKStatus = {
  path?: string;
  version?: string;
  install?: string;
  offPath?: boolean;
  agents?: {id: string; on: boolean; blocked?: string; noHook?: boolean}[];
  gain?: {saved: number; pct: number; commands: number};
  note?: string;
};

export function RTKPage({colors}: {colors: Colors}) {
  const rpc = useRpc(officialApi);
  const [data, setData] = useState<RTKStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);

  const run = async (path = 'library/rtk', body?: unknown) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await rpc({path, method: body === undefined ? 'GET' : 'POST', body});
      if (!result.ok) throw new Error(result.error || 'RTK 请求失败');
      setData(result.data as RTKStatus);
    } catch (failure) {
      setError(String(failure));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  useEffect(() => { void run(); }, []);

  const agents = (data?.agents ?? []).map(({id, on, blocked, noHook}) => ({
    agent: id,
    on,
    blocked: !on ? blocked || (noHook ? '当前 Agent 不支持 RTK 钩子。' : !data?.path ? '请先安装 RTK。' : undefined) : undefined,
  }));
  const title = data?.version ? `RTK ${data.version}` : 'RTK';
  const installation = data ? data.path || '尚未安装 RTK。可通过 Magpie 安装，或到官网下载。' : busy ? '正在读取主机状态' : '主机状态未确认';

  return <View style={{gap: 18}}>
    <ToolCard name={title} description="RTK 精简 Agent 执行的命令输出，减少模型读取的 token。" colors={colors} iconBackground="#303139"
      icon={<ProviderIcon icon="rtk" name="RTK" size={24} color={colors.text}/> }>
      <Text selectable style={toolNote(colors)}>{installation}</Text>
      {!!data?.install && !data.path && <Text selectable style={toolNote(colors)}>{data.install}</Text>}
      <View style={flow}>
        {!!data && <ToolButton title={data.path ? '更新 RTK' : '安装 RTK'} colors={colors} disabled={busy}
          onPress={() => void run(data.path ? 'library/rtk/upgrade' : 'library/rtk/install', {})}/>}
        <ToolButton title="获取 RTK ↗" colors={colors} link onPress={() => {
          setError('');
          void openExternalUrl('https://www.rtk-ai.app/').catch(() => setError('无法打开 RTK 官网。'));
        }}/>
        <ToolButton title="重新检测" colors={colors} disabled={busy} onPress={() => void run()}/>
        {data?.offPath && <ToolButton title="加入 Agent PATH" colors={colors} disabled={busy} onPress={() => void run('library/rtk/path', {})}/>}
        {busy && <ActivityIndicator color={colors.green}/>}
      </View>
      {!!error && <Text accessibilityRole="alert" selectable style={{color: colors.red}}>{error}</Text>}
      {!!data?.note && <Text style={toolNote(colors)}>{data.note}</Text>}
    </ToolCard>
    <ToolAgentSwitches name="RTK" colors={colors} busy={busy} agents={agents}
      onToggle={(agent, on) => void run('library/rtk', {agent, on})}/>
    {data?.gain && <Text style={toolNote(colors)}>已执行 {data.gain.commands} 次 · 节省 {data.gain.saved} token · {data.gain.pct.toFixed(1)}%</Text>}
  </View>;
}
