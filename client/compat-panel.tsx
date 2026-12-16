import { useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "./ui";
import { magpieCompat } from "../shared/contracts";
import { pluginId } from "../shared/plugin-identity";

const queryKey = [pluginId, "compat"];

const DOT: Record<string, string> = { ok: "#3fb950", degraded: "#d29922", broken: "#f85149" };

export function CompatPanel({ colors }: {
  colors: { card: string; line: string; pill: string; text: string; muted: string; red: string };
}) {
  const [open, setOpen] = useState(false);
  const rpc = useRpc(magpieCompat);
  const cache = useQueryClient();
  const query = useQuery({ queryKey, queryFn: () => rpc({ action: "status" }), refetchInterval: false });
  const repair = useMutation({
    mutationFn: (ids?: string[]) => rpc({ action: "repair", ids }),
    onSuccess: (next) => cache.setQueryData(queryKey, next),
    onError: () => void query.refetch(),
    retry: false,
  });
  const report = query.data;
  const busy = repair.isPending || query.isPending;
  const text = { color: colors.text, fontSize: 14 };
  const muted = { color: colors.muted, fontSize: 13, lineHeight: 20 };
  const button = (label: string, onPress: () => void, primary = false) => (
    <Pressable accessibilityRole="button" disabled={busy} onPress={onPress}
      style={{ backgroundColor: primary ? colors.text : colors.pill, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 8 }}>
      <Text style={{ ...text, color: primary ? colors.card : colors.text }}>{label}</Text>
    </Pressable>
  );
  const score = report?.score ?? 0;
  const dot = score === 100 ? DOT.ok : score >= 60 ? DOT.degraded : DOT.broken;
  const label = report ? `${score}% · ${report.ok}/${report.total}` : "…";
  return <View style={{ backgroundColor: colors.card, borderColor: colors.line, borderWidth: 1, borderRadius: 14, padding: 16, gap: 12 }}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
      accessibilityLabel={open ? "收起兼容性自查" : "展开兼容性自查"}
      onPress={() => setOpen(!open)} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: dot }} />
      <Text style={{ ...text, fontWeight: "600", flex: 1 }}>兼容性 {label}</Text>
      {busy && <ActivityIndicator color={colors.text} />}
      <Text style={{ ...muted, opacity: 0.8 }}>{open ? "收起 ▴" : "展开 ▾"}</Text>
    </Pressable>
    {!!report?.upgraded && <Text accessibilityLiveRegion="polite" style={{ ...text, color: DOT.degraded }}>
      检测到 Magpie 升级 {report.upgraded.from} → {report.upgraded.to}，已自动修复 {report.upgraded.repaired} 项。
    </Text>}
    {open && <>
      <Text style={muted}>面板直读 Magpie 的追踪、资源库与回收站文件；升级后结构有变时这里会掉分并可一键修复。</Text>
      {report?.items.map((item) => (
        <View key={item.id} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: DOT[item.state] }} />
          <View style={{ flex: 1 }}>
            <Text style={text}>{item.title}{item.counted ? "" : "（提示项）"}</Text>
            <Text style={muted}>{item.detail}</Text>
          </View>
        </View>
      ))}
      {!!report?.repairs.length && <View style={{ gap: 4 }}>
        <Text style={{ ...text, fontWeight: "600" }}>最近一次修复</Text>
        {report.repairs.map((entry, index) => (
          <Text key={`${entry.id}-${index}`} style={{ ...muted, color: entry.ok ? colors.muted : colors.red }}>
            {entry.ok ? "✓" : "✗"} {entry.action}：{entry.detail}
          </Text>
        ))}
      </View>}
      {query.isError && <Text accessibilityRole="alert" style={{ ...muted, color: colors.red }}>未能完成自查，请重试。</Text>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {report && report.ok < report.total && button("一键修复", () => repair.mutate(undefined), true)}
        {button(busy ? "自查中…" : "重新自查", () => void query.refetch())}
      </View>
    </>}
  </View>;
}
