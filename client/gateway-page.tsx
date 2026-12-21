import { useState } from 'react';
import { copyText } from '@getpaseo/plugin/client/ui';
import { Pressable, Text, View } from './ui';
import { object, value } from './gateway-data';
import { flow, type Colors } from './controls';

type Props = { data: unknown; colors: Colors; loading: boolean; refresh: () => void };

export function GatewayPage({ data, colors: c, loading, refresh }: Props) {
  const g = object(object(data).gateway);
  const url = value(g.url);
  const calls = Array.isArray(g.calls) ? g.calls.length : 0;
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = async () => {
    try {
      await copyText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const label = { color: c.text, fontSize: 14 };
  const note = { color: c.muted, fontSize: 13, lineHeight: 20 };
  const button = (title: string, action: () => void, disabled: boolean) => (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={action}
      style={({ pressed }) => ({
        padding: 10, borderRadius: 7, backgroundColor: c.pill, opacity: disabled || pressed ? 0.5 : 1,
      })}>
      <Text style={label}>{title}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: 16, gap: 12, borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
      <Text style={{ ...label, fontWeight: '600' }}>网关 · {g.running ? '运行中' : '未运行'}</Text>
      <Text style={{ ...note, color: g.running && g.mine ? c.green : c.muted }}>
        {g.running
          ? g.mine ? '由当前 Magpie TS 提供服务' : `网关归属异常 ${value(g.version)}`
          : value(g.error) || '尚未提供服务'}
      </Text>
      <Text style={note}>{value(g.models)} 个模型 · {calls} 条最近请求 · 五种 API</Text>
      {copied === false && <Text accessibilityRole="alert" style={{ color: c.red }}>剪贴板写入失败，可长按选择下方文本复制</Text>}
      <Text selectable style={label}>{url || '后端未返回网关地址'}</Text>
      <View style={flow}>
        {button('复制地址', copy, !url)}
        {button('刷新状态', () => { setCopied(null); refresh(); }, loading)}
        {copied && <Text accessibilityLiveRegion="polite" style={note}>已复制到当前设备</Text>}
      </View>
      {!!g.older && <Text style={{ color: c.red }}>网关由旧版本提供服务，当前配置与运行版本存在差异。</Text>}
    </View>
  );
}
