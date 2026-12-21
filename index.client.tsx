import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";

import { MagpieManagerPanel } from "./client/panel";
import { reconcilePiCatalog } from "./shared/contracts";
import { pluginDisplayName, pluginId, nativeIcon } from "./shared/plugin-identity";

function SidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon={nativeIcon}
      label={pluginDisplayName}
      active={currentScreen?.screenId === pluginId}
      onPress={() => openScreen({ screenId: pluginId })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  // Registration runs even when the user goes straight to Paseo's Pi picker.
  void client.rpc(reconcilePiCatalog, {}).catch(() => {
    console.warn("Magpie TS: Pi 目录初始化未完成，将在接入或打开会话时重试。");
  });

  // Full screen — reachable from the sidebar without opening an agent
  client.addScreen({
    id: pluginId,
    title: pluginDisplayName,
    Component: MagpieManagerPanel,
  });

  // Sidebar entry in the left rail
  client.addSidebarHeaderItem({
    id: pluginId,
    title: pluginDisplayName,
    Component: SidebarItem,
  });

  // Workspace panel inside an agent session
  client.addWorkspacePanel({
    id: `${pluginId}-panel`,
    title: pluginDisplayName,
    icon: nativeIcon,
    context: "agent",
    Component: MagpieManagerPanel,
  });
  client.addCommandCenterItem({
    id: `open-${pluginId}`,
    title: pluginDisplayName,
    icon: nativeIcon,
    keywords: [pluginId, "magpie", "provider", "relay", "中转"],
    context: "global",
    onSelect: (ctx) => {
      ctx.openScreen({ screenId: pluginId });
    },
  });
  return () => {};
}
