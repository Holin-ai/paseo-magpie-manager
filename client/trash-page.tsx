import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "./ui";
import { useRpc } from "@getpaseo/plugin/client";
import { translate, useLanguage } from "./i18n";
import { magpieTrash, type TrashItem, type TrashReport } from "../shared/contracts";
import { flow, heading, surface, type Colors } from "./controls";

const RETENTION_MS = 3 * 24 * 60 * 60 * 1000;
const fmtDate = (value?: string) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};
const fmtSize = (size?: number) => {
  if (!size) return "";
  return size >= 1048576 ? `${(size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
};
const expiresIn = (deleted?: string) => {
  if (!deleted) return "";
  const at = Date.parse(deleted);
  if (!Number.isFinite(at)) return "";
  const left = at + RETENTION_MS - Date.now();
  if (left <= 0) return "即将自动删除";
  const hours = Math.ceil(left / 3600000);
  return hours < 24 ? `${hours} 小时后自动删除` : `${Math.ceil(hours / 24)} 天后自动删除`;
};

export function TrashPage({ colors, compact, revision }: { colors: Colors; compact: boolean; revision: number }) {
  useLanguage();
  const rpc = useRpc(magpieTrash);
  const [report, setReport] = useState<TrashReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<{ mode: "one"; item: TrashItem } | { mode: "all" } | null>(null);
  const load = useCallback(async () => {
    try {
      setError("");
      const result = await rpc({ action: "list" });
      if (!result.ok) throw new Error(result.error || "读取回收站失败");
      setReport(result);
    } catch (caught) {
      setError(String(caught));
    }
  }, [rpc]);
  useEffect(() => { void load(); }, [load, revision]);
  const run = async (input: Parameters<typeof rpc>[0]) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await rpc(input);
      if (!result.ok) throw new Error(result.error || "操作失败");
      setReport(result);
      setConfirm(null);
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  };
  const items = report?.items ?? [];
  const note = { color: colors.muted, fontSize: 12, lineHeight: 18 };
  const button = (label: string, action: () => void, danger = false, disabled = false) => (
    <Pressable accessibilityRole="button" disabled={busy || disabled} onPress={action}
      style={{ paddingVertical: 9, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.pill, opacity: busy || disabled ? 0.45 : 1 }}>
      <Text style={{ color: danger ? colors.red : colors.text, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
  return <View style={{ gap: 14 }}>
    <View style={{ ...flow, justifyContent: "space-between" }}>
      <View style={{ ...flow, gap: 10 }}>
        <Text style={{ ...heading(colors), fontSize: 18 }}>回收站</Text>
        <Text style={note}>{items.length} 个条目</Text>
      </View>
      <View style={flow}>
        {button("刷新", () => void load(), false, busy)}
        {button("清空回收站", () => setConfirm({ mode: "all" }), true, !items.length || busy)}
      </View>
    </View>
    <Text style={note}>回收站条目超过 3 天会自动永久删除；也可以手动恢复或永久删除，永久删除后不可恢复。{report?.trashDir ? ` 目录：${report.trashDir}` : ""}</Text>
    {!!report?.message && <Text selectable style={{ color: colors.green, fontSize: 12 }}>{report.message}</Text>}
    {!!error && <Text accessibilityRole="alert" selectable style={{ color: colors.red, fontSize: 13 }}>{error}</Text>}
    {!!confirm && <View style={surface(colors)}>
      <Text style={{ color: colors.text, fontSize: 14, fontWeight: "600" }}>
        {confirm.mode === "all" ? "清空回收站？" : `永久删除「${confirm.item.title || confirm.item.id || confirm.item.key}」？`}
      </Text>
      <Text style={note}>
        {confirm.mode === "all"
          ? `当前回收站里的 ${items.length} 个条目会全部彻底删除，无法恢复。`
          : "该会话的文件和记录会被彻底删除，无法恢复。"}
      </Text>
      <View style={flow}>
        {button(busy ? "处理中…" : confirm.mode === "all" ? "确认清空" : "确认永久删除", () => {
          if (confirm.mode === "all") void run({ action: "empty" });
          else void run({ action: "purge", keys: [confirm.item.key] });
        }, true)}
        {button("取消", () => setConfirm(null), false, busy)}
      </View>
    </View>}
    {!report && !error && <View style={flow}><ActivityIndicator color={colors.purple}/><Text style={note}>正在读取回收站…</Text></View>}
    {!!report && !items.length && <View style={surface(colors)}><Text style={{ color: colors.text }}>回收站为空</Text></View>}
    {!!items.length && <View style={surface(colors)}>
      {items.map((item, index) => {
        const meta = [item.name || item.agent, item.cwd, item.gateway ? translate("网关") : "", fmtSize(item.size), item.deleted ? translate(`删除于 ${fmtDate(item.deleted)}`) : ""].filter(Boolean).join(" · ");
        const expiry = translate(expiresIn(item.deleted));
        return <View key={item.key} style={{ paddingVertical: 12, borderTopWidth: index ? 1 : 0, borderColor: colors.line, gap: 8 }}>
          <View style={{ ...flow, alignItems: "flex-start", flexWrap: "nowrap" }}>
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 14, fontWeight: "600" }}>{item.title || item.id || item.key}</Text>
              <Text numberOfLines={2} style={note}>{[meta, expiry].filter(Boolean).join(" · ")}</Text>
            </View>
            <View style={{ ...flow, flexShrink: 0 }}>
              {button("恢复", () => void run({ action: "restore", key: item.key }))}
              {button("永久删除", () => setConfirm({ mode: "one", item }), true)}
            </View>
          </View>
          {compact && <Text numberOfLines={1} style={note}>{item.key}</Text>}
        </View>;
      })}
    </View>}
  </View>;
}
