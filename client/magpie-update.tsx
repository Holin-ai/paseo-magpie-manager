import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { magpieUpdate } from "../shared/contracts";
import { pluginId } from "../shared/plugin-identity";
import { officialIcons } from "./official-icons";

const queryKey = [pluginId, "update"];

export function MagpieUpdate({ colors, refresh }: {
  colors: { card: string; line: string; pill: string; text: string; muted: string; red: string };
  refresh: () => Promise<void>;
}) {
  const rpc = useRpc(magpieUpdate);
  const cache = useQueryClient();
  const [confirmation, setConfirmation] = useState("");
  const query = useQuery({
    queryKey,
    queryFn: () => rpc({ action: "status" }),
    refetchInterval: (query) => {
      const phase = query.state.data?.phase;
      return phase === "checking" || phase === "installing" ? 1500 : false;
    },
  });
  const action = useMutation({
    mutationFn: (target: string) => rpc(target ? { action: "install", target } : { action: "check" }),
    onSuccess: (next) => cache.setQueryData(queryKey, next),
    onError: () => void query.refetch(),
    onSettled: () => setConfirmation(""),
    retry: false,
  });
  const state = query.data;
  const phase = state?.phase;
  useEffect(() => {
    if (phase === "updated") void refresh();
  }, [phase, refresh]);
  const busy = action.isPending || query.isPending || phase === "checking" || phase === "installing";
  const text = { color: colors.text, fontSize: 14 };
  const muted = { color: colors.muted, fontSize: 13, lineHeight: 20 };
  const button = (label: string, onPress: () => void, primary = false) => (
    <Pressable accessibilityRole="button" disabled={busy} onPress={onPress}
      style={{ backgroundColor: primary ? colors.text : colors.pill, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 8 }}>
      <Text style={{ ...text, color: primary ? colors.card : colors.text }}>{label}</Text>
    </Pressable>
  );
  return <View style={{ backgroundColor: colors.card, borderColor: colors.line, borderWidth: 1, borderRadius: 14, padding: 16, gap: 12 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Icon icon={officialIcons.magpie} size={24} color={colors.text} />
      <Text style={{ ...text, fontWeight: "600", flex: 1 }}>Magpie 本体 {state?.version}</Text>
      {busy && <ActivityIndicator color={colors.text} />}
    </View>
    <Text style={muted}>更新当前 Paseo 主机上的 Magpie 服务。面板插件版本保持不变。</Text>
    {!!state?.message && <Text accessibilityLiveRegion="polite" style={{ ...text, color: phase === "failed" ? colors.red : colors.text }}>{state.message}</Text>}
    {query.isError || action.isError ? <Text accessibilityRole="alert" style={{ ...muted, color: colors.red }}>未能确认更新状态，请重新获取状态。</Text> : null}
    {query.isError || action.isError ? button("重新获取状态", () => { action.reset(); void query.refetch(); }) : !busy && <>
      {phase === "available" && confirmation === state?.target ? <>
        <Text style={muted}>确认更新至当前渠道的最新版本？Magpie 可能重启，模型请求会短暂中断。建议等正在进行的任务结束再更新。</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {button("取消", () => setConfirmation(""))}
          {button("确认更新", () => action.mutate(confirmation), true)}
        </View>
      </> : <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {phase === "available" && state && button("更新 Magpie", () => setConfirmation(state.target), true)}
        {button(phase === "idle" ? "检查 Magpie 更新" : "重新检查", () => action.mutate(""))}
      </View>}
    </>}
  </View>;
}
