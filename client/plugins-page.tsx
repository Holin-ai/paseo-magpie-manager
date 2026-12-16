/**
 * client/plugins-page.tsx — Magpie 社区插件的入口面板。
 * 每个插件一张卡：状态、版本、提供者与登录态、页面服务地址。
 * 页面服务能连上就给「打开插件页」按钮，连不上就显示端口与原因，绝不假装能开。
 */
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "./ui";
import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { magpiePlugins, type PluginItem, type PluginReport } from "../shared/contracts";
import { flow, heading, surface, type Colors } from "./controls";

type Props = { colors: Colors; compact: boolean; revision: number };

const openUrl = async (url: string) => {
  const opener = openExternalUrl as unknown as ((target: string) => Promise<void>) | undefined;
  if (typeof opener === "function") { await opener(url); return; }
  const host = globalThis as unknown as { open?: (target: string, name?: string) => unknown };
  host.open?.(url, "_blank");
};

function Pill({ text, tone, colors }: { text: string; tone: "on" | "off" | "warn"; colors: Colors }) {
  const color = tone === "on" ? colors.green : tone === "warn" ? "#c8892f" : colors.muted;
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: color + "1f" }}>
      <Text style={{ color, fontSize: 12 }}>{text}</Text>
    </View>
  );
}

function PluginCard({ item, colors: c, busy, act }: { item: PluginItem; colors: Colors; busy: boolean; act: (action: "toggle" | "reload") => void }) {
  const page = item.page;
  const pageReady = !!page?.up && !!page?.url;
  const btn = (label: string, onPress: () => void, tone: "plain" | "accent" | "danger" = "plain", disabled = false) => (
    <Pressable accessibilityRole="button" disabled={busy || disabled} onPress={onPress}
      style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, backgroundColor: c.pill, opacity: busy || disabled ? .45 : 1 }}>
      <Text style={{ color: tone === "danger" ? c.red : tone === "accent" ? c.purple : c.text, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ ...surface(c), gap: 10 }}>
      <View style={{ ...flow, justifyContent: "space-between" }}>
        <View style={{ ...flow, gap: 8, flexShrink: 1 }}>
          <Text style={{ ...heading(c), fontSize: 15 }}>{item.name}</Text>
          {item.version && <Text style={{ color: c.muted, fontSize: 12 }}>v{item.version}</Text>}
          <Pill text={item.enabled ? "已启用" : "已停用"} tone={item.enabled ? "on" : "off"} colors={c} />
        </View>
        <View style={{ ...flow, gap: 6 }}>
          {btn(item.enabled ? "停用" : "启用", () => act("toggle"), item.enabled ? "danger" : "plain")}
          {btn("重载", () => act("reload"))}
        </View>
      </View>

      <Text selectable style={{ color: c.muted, fontSize: 12 }}>{item.spec}</Text>

      <View style={{ gap: 6 }}>
        <Text style={{ color: c.text, fontSize: 13, fontWeight: "600" }}>插件页</Text>
        {page ? (
          <View style={{ ...flow, gap: 8 }}>
            {btn(pageReady ? "打开插件页" : "页面服务未监听", () => { if (pageReady && page?.url) void openUrl(page.url); }, pageReady ? "accent" : "plain", !pageReady)}
            <Text selectable style={{ color: c.muted, fontSize: 12 }}>{page.url ?? "无服务端口"}</Text>
            {pageReady && page?.port ? <Pill text={`:${page.port} 在线`} tone="on" colors={c} /> : <Pill text="离线" tone="warn" colors={c} />}
          </View>
        ) : (
          <Text style={{ color: c.muted, fontSize: 12 }}>这个插件没有声明页面服务</Text>
        )}
      </View>

      <View style={{ gap: 6 }}>
        <Text style={{ color: c.text, fontSize: 13, fontWeight: "600" }}>提供者</Text>
        {(item.providers.length ? item.providers : [{ id: "—", name: "无", models: null, state: "", signedIn: false, loginCommand: "" }]).map((provider) => (
          <View key={provider.id} style={{ ...flow, gap: 8 }}>
            <Text style={{ color: c.text, fontSize: 13 }}>{provider.id}</Text>
            <Text style={{ color: c.muted, fontSize: 12 }}>
              {provider.name}{provider.models !== null ? ` · ${provider.models} 模型` : ""}
            </Text>
            <Pill text={provider.signedIn ? "已登录" : "未登录"} tone={provider.signedIn ? "on" : "warn"} colors={c} />
            {!provider.signedIn && !!provider.loginCommand && (
              <Text selectable style={{ color: c.muted, fontSize: 12 }}>{provider.loginCommand}</Text>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

export function PluginsPage({ colors: c, compact, revision }: Props) {
  const rpc = useRpc(magpiePlugins);
  const [report, setReport] = useState<PluginReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setError("");
      const result = await rpc({ action: "list" });
      setReport(result);
      if (!result.ok) setError(result.error ?? "读取插件失败");
    } catch (caught) {
      setError(String(caught));
    }
  }, [rpc]);

  useEffect(() => { void load(); }, [load, revision]);

  const act = useCallback(async (item: PluginItem, action: "toggle" | "reload") => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await rpc(action === "toggle" ? { action, spec: item.spec, on: !item.enabled } : { action, spec: item.spec });
      setReport(result);
      if (!result.ok) setError(result.error ?? "操作失败");
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  }, [busy, rpc]);

  const items = report?.items ?? [];
  return (
    <ScrollView contentContainerStyle={{ padding: compact ? 14 : 22, gap: 12 }}>
      <View style={{ ...flow, justifyContent: "space-between" }}>
        <View style={{ ...flow, gap: 8 }}>
          <Text style={{ ...heading(c), fontSize: 17 }}>插件</Text>
          <Text style={{ color: c.muted, fontSize: 12 }}>
            {items.length} 个社区插件{report?.bun ? ` · Bun ${report.bun}` : ""}
          </Text>
        </View>
        <View style={{ ...flow, gap: 6 }}>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void load()}
            style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, backgroundColor: c.pill, opacity: busy ? .45 : 1 }}>
            <Text style={{ color: c.text, fontSize: 13 }}>重新清点</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void openUrl(report?.webPluginsUrl ?? "http://127.0.0.1:3430/plugins/")}
            style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, backgroundColor: c.pill }}>
            <Text style={{ color: c.text, fontSize: 13 }}>Magpie 网页插件目录</Text>
          </Pressable>
        </View>
      </View>

      {!!error && <Text selectable accessibilityRole="alert" style={{ color: c.red, fontSize: 13 }}>{error}</Text>}
      {!report && !error && <ActivityIndicator color={c.purple} />}
      {report && !items.length && !error && (
        <View style={surface(c)}>
          <Text style={{ color: c.muted, fontSize: 13 }}>{report.message || "没有安装社区插件"}</Text>
          <Text selectable style={{ color: c.muted, fontSize: 12 }}>添加：magpie plugin add {"<name | npm | git | path>"}</Text>
        </View>
      )}
      {items.map((item) => (
        <PluginCard key={item.spec} item={item} colors={c} busy={busy} act={(action) => void act(item, action)} />
      ))}
    </ScrollView>
  );
}
