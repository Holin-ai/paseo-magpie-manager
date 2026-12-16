# Magpie · Paseo 插件

在 Paseo 桌面端和手机端管理同一台主机上的 **Pi、Codex、Claude Code**：切换模型、分发资源、继续会话并查看用量。

![桌面端英文界面：Pi、Codex 和 Claude Code 的接入状态、配置方案和今日用量](docs/desktop-en.png)

[使用说明](#使用说明) · [手机预览](#手机预览) · [安装](#安装) · [下载 ZIP](https://github.com/Holin-ai/paseo-magpie-manager/releases/latest)

这是 [Magpie](https://usemagpie.ai/docs/start) 的 Paseo 管理面板，不包含 Magpie 本体。界面显示 **Magpie**，插件注册 ID 和 GitHub 仓库名均为 `paseo-magpie-manager`。手机只需连接已配置好的 Paseo 主机。界面支持简体中文和 English，可在 **设置 → 语言** 切换。文中界面使用演示数据。

## 使用说明

在 Paseo 侧边栏打开 **Magpie**，或在命令中心搜索 **Magpie**。桌面端使用顶部导航，手机端使用底部导航。

### 第一次接入 Agent

1. 在主机上安装需要使用的 Agent CLI。进入 **模型 → 供应商**，添加或选择供应商，检测并勾选需要的模型，保存设置。
2. 回到 **Agent**，打开目标 Agent 的接入开关，选择模型和思考等级。可以只调整一个 Agent。配置变更会写入当前 Paseo 主机。
3. 需要以后一起切回时，在 **配置方案 → 保存当前** 输入名称。方案包含各 Agent 的设置、模型列表和资源分发选择。选择方案可以先查看摘要，点击 **应用方案** 后才切换。同名保存需要确认覆盖。

### 资源与会话

| 操作 | 在面板中如何完成 |
| --- | --- |
| 分发技能 | 打开 **资源库 → Skills**。本机已有技能先导入，点选目标 Agent，核对后点击 **应用更改**。关闭面板会清空尚未提交的选择。 |
| 配置资源 | 在 **资源库** 管理 MCP 服务、指令、Hooks 和子 Agent，确认分发目标。 |
| 继续会话 | 在 **会话** 选择 Agent，展开项目。点击 **继续** 复制命令，在对应主机的终端执行。 |
| 换 Agent | 打开 **换 Agent 继续**，选择目标。需要转换时，确认后由 Magpie 创建新会话，保留原会话并复制命令。 |
| 迁移项目 | 在支持迁移的 Claude Code 原生项目点 **⋯ → 迁移项目会话**。先关闭相关编辑器和会话，输入新绝对路径并预览。确认前核对会话数、大小及路径。操作覆盖完整项目，包括筛选隐藏的记录。完成后记下恢复清单位置。 |
| 查看用量 | 打开 **用量** 查看趋势、排行和请求日志。费用估算取决于 Magpie 的统计和定价数据。 |

### 回收站与其他页面

| 功能 | 在哪里操作 |
| --- | --- |
| 回收站 | 右上角垃圾桶图标。会话移入回收站后可恢复；保留超过 3 天的条目会自动永久删除，也可手动永久删除单个条目或清空回收站。 |
| 请求日志 | **用量 → 请求日志**。**用量** 页可清空请求日志并重置统计，清空前自动备份 `usage.jsonl`。 |
| 社区插件 | **插件** 页列出 `magpie plugin ls` 中的社区插件、版本、启用状态、页面服务端口与探活结果，并提供打开插件页的入口。 |
| 兼容性自查 | **设置 → 兼容性** 检查 Magpie 升级后的追踪、资源库与回收站文件结构，支持一键修复。 |
| 语言 | **设置 → 语言** 在简体中文与 English 之间切换，偏好随主机 Magpie 配置保存。 |

### 上下文工具

打开 **资源库 → RTK / billion-context / context-mode**，分别查看说明、版本并开关 Pi、Codex、Claude Code。手机端在资源库的 **更多** 中找。切换后重启对应 Agent。

- **RTK** 通过 Magpie 安装和更新，用来精简命令输出；Codex 还需要信任对应的 RTK 钩子。
- **billion-context** 压缩长会话的历史消息；Codex 开关只管理 MCP 接入，需要有可用的本地 `bili` 代理，要压缩模型请求则通过 `bili codex` 启动。
- **context-mode** 在本地保存和检索工具输出，需要主机提供 Node.js 24.15 或更新版本。


### 手机预览

| Agent | 模型 | 资源库 |
| :---: | :---: | :---: |
| <a href="docs/agent-mobile.png"><img src="docs/agent-mobile.png" width="260" alt="手机端 Agent：Pi、Codex 和 Claude Code 的接入与模型设置"></a> | <a href="docs/models-mobile.png"><img src="docs/models-mobile.png" width="260" alt="手机端模型：按供应商分组的模型列表、搜索与收藏"></a> | <a href="docs/library-mobile.png"><img src="docs/library-mobile.png" width="260" alt="手机端资源库：Skills 分发、MCP、指令与上下文工具入口"></a> |

## 安装

1. 在 **运行 Paseo daemon 的主机**启用 Paseo 插件，需要 Paseo 0.15.0 或更新版本。用运行 daemon 的同一个系统账户安装。
2. **先安装 Magpie 并开启 Web 管理服务**，再按[安装与连接指南](docs/setup.md)配置 Web 密钥。已有服务可直接看[已有 Magpie 服务](docs/setup.md#已有-magpie-服务)。
3. 选下面任一方式安装插件。运行 `paseo plugin ls paseo-magpie-manager`，确认状态为 `running` 后，从 Paseo 侧边栏打开 **Magpie**。

### 通过 GitHub 安装

```bash
paseo plugin add git:Holin-ai/paseo-magpie-manager --ref main
```

### 通过 ZIP 安装

从 [Releases](https://github.com/Holin-ai/paseo-magpie-manager/releases/latest) 下载 `paseo-magpie-manager-v0.3.0.zip` 到主机，在下载目录运行。解压后的目录是插件的运行目录，请保留。

```bash
mkdir -p "$HOME/paseo-plugins"
unzip paseo-magpie-manager-v0.3.0.zip -d "$HOME/paseo-plugins"
paseo plugin add "$HOME/paseo-plugins/paseo-magpie-manager"
```

两种方式都由 Paseo 加载 TypeScript 入口，日常使用无需执行 `npm ci`。

## 更新

- **Magpie 本体**　打开右上角 **设置 → Magpie 本体 → 检查 Magpie 更新**，按提示确认。更新可能重启服务，建议等任务结束后操作，期间请勿重载插件。
- **旧 ID 迁移**　如果还在使用 `magpie-manager`，先运行 `paseo plugin disable magpie-manager`，再按[安装](#安装)添加新 ID。新面板正常后可移除旧条目。此操作不重置同一系统账户下的 Magpie 配置、主题和收藏。
- **Git 安装的插件**　运行 `paseo plugin update paseo-magpie-manager`。
- **目录安装的插件**　先备份旧目录，用新版本替换目录内容，保持路径不变，再运行 `paseo plugin reload paseo-magpie-manager`。

## 常见问题

| 现象 | 处理方法 |
| --- | --- |
| 插件显示 running，面板却连接失败 | 检查 Magpie Web 管理服务及 `MAGPIE_WEB_ORIGIN`。默认管理地址为 `http://127.0.0.1:3430`，模型网关端口 3425 用于模型请求。 |
| 提示未设置密钥或登录失败 | 按[连接指南](docs/setup.md)检查服务和插件是否使用同一个 Web 密钥。Paseo daemon 环境变量优先于密钥文件。 |
| 找不到 Magpie 或 Agent | 检查 daemon 用户及其 `PATH`。Magpie 还可通过 `MAGPIE_BIN` 指定可执行文件的绝对路径。安装 Agent 后刷新面板。 |
| Git 安装失败 | 确认主机可以访问 GitHub，或下载 Release 中的 ZIP 使用目录安装。 |
| 没有迁移入口 | 迁移仅适用于有工作目录的可写 Claude Code 原生项目。网关记录、只读项目和混合 WSL 环境不支持。 |

插件运行在所选主机的 Paseo daemon 下，可读取会话内容、修改本机配置和调用 Magpie 更新。只在可信主机安装。请勿公开管理端口、带登录参数的链接、Web 密钥或供应商凭据。

## 源码与测试

`index.client.tsx` 注册界面，`client/` 包含 Agent、模型、资源库、会话、用量、插件页面与设置，并提供中英文界面。`index.server.ts` 与 `server/` 连接同机 Magpie，`shared/` 定义 RPC。`paseo-plugin.json` 声明插件入口信息和 Paseo 版本要求。

开发环境建议使用 Node.js 22.23 或更新的兼容版本，配合 npm。以下命令在源码根目录运行。

```bash
npm ci
npm run typecheck
npm test
```

`npm test` 使用模拟服务和测试数据。已配置本机 Magpie 的开发者还可运行 `npm run test:live` 验证只读接口。请勿将本机配置或测试日志提交到仓库。

本项目基于 [Paseo Magpie Manager](https://github.com/noraluca0lwl-hub/paseo-magpie-manager) 的面板代码整理，使用 [Paseo 插件 SDK](https://paseo.sh/docs/plugins) 和 [Magpie](https://github.com/yetone/magpie) 提供的接口与图标。
