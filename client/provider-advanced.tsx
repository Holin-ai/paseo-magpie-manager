import { Pressable, Switch, Text, TextInput, View } from "./ui";
import { supportedSetting } from "./provider-capabilities";
export type Advanced = {
  proxy: string;
  modelsURL: string;
  extraBody: string;
  http1: boolean;
  insecureTLS: boolean;
  passErrors: boolean;
};
export const emptyAdvanced: Advanced = {
  proxy: "",
  modelsURL: "",
  extraBody: "{}",
  http1: false,
  insecureTLS: false,
  passErrors: false,
};
export function advancedFrom(value: Record<string, unknown>): Advanced {
  return {
    proxy: String(value.proxy ?? ""),
    modelsURL: String(value.modelsURL ?? ""),
    extraBody: JSON.stringify(value.extraBody ?? {}, null, 2),
    http1: !!value.http1,
    insecureTLS: !!value.insecureTLS,
    passErrors: !!value.passErrors,
  };
}
export function advancedPayload(value: Advanced) {
  const extraBody = JSON.parse(value.extraBody);
  if (!extraBody || Array.isArray(extraBody) || typeof extraBody !== "object")
    throw new Error("额外请求体需为 JSON 对象");
  for (const key of ["proxy", "modelsURL"] as const) {
    if (
      !value[key].trim() ||
      (key === "proxy" && value[key].trim() === "direct")
    )
      continue;
    const u = new URL(value[key]);
    if (
      !(
        key === "proxy"
          ? ["http:", "https:", "socks5:", "socks5h:"]
          : ["http:", "https:"]
      ).includes(u.protocol)
    )
      throw new Error(`${key} 地址协议错误`);
  }
  return {
    proxy: value.proxy.trim(),
    modelsURL: value.modelsURL.trim(),
    extraBody,
    http1: value.http1,
    insecureTLS: value.insecureTLS,
    passErrors: value.passErrors,
  };
}
export function ProviderAdvanced({
  value,
  onChange,
  colors: c,
  busy,
  provider = {},
}: {
  provider?: Record<string, unknown>;
  value: Advanced;
  onChange: (v: Advanced) => void;
  colors: { text: string; muted: string; pill: string };
  busy: boolean;
}) {
  const text = { color: c.text, fontSize: 14 };
  return (
    <View style={{ gap: 12 }}>
      {(
        [
          ["extraBody", "额外请求体 JSON"],
          ["modelsURL", "模型列表 URL"],
        ] as const
      ).map(([key, label]) => (
        <View key={key} style={{ gap: 6 }}>
          <Text style={{ color: c.muted }}>{label}</Text>
          <TextInput
            accessibilityLabel={label}
            editable={!busy}
            value={value[key]}
            onChangeText={(v) => onChange({ ...value, [key]: v })}
            autoCapitalize="none"
            multiline={key === "extraBody"}
            style={{
              ...text,
              padding: 12,
              borderRadius: 7,
              backgroundColor: c.pill,
              minHeight: key === "extraBody" ? 100 : 42,
              textAlignVertical: "top",
            }}
          />
        </View>
      ))}
      <Text style={{ color: c.muted, fontSize: 13 }}>
        额外请求体默认补充缺失字段。以 !
        开头可覆盖同名字段，模型和流式开关除外。
      </Text>
    </View>
  );
}
