# Magpie · Paseo 插件

在 Paseo 里管理同一台主机上的 **Pi、Claude Code、Codex**：配置供应商和模型、接入 Agent、分发技能与 MCP、继续会话、查看用量，并对经过网关的请求做脱敏。

![桌面端界面：Pi、Codex 和 Claude Code 的接入状态与今日用量](docs/desktop-en.png)

[安装](#安装) · [第一次使用](#第一次使用) · [面板说明](#面板说明) · [下载安装包](https://github.com/Holin-ai/paseo-magpie-manager/releases/latest)

侧边栏显示 **Magpie**。插件 ID 和仓库名都是 `paseo-magpie-manager`。当前版本 **0.5.0**。

这是独立的 TypeScript 插件：网关跑在 Paseo 插件进程里，发行包已经带上解析配置所需的 JavaScript。安装后即可使用，不必再装 Magpie 本体、Go，也不必按 CPU 架构另下可执行文件。手机端连上已经装好插件的 Paseo 主机即可，不用在手机上再装一份。

界面支持简体中文和 English，在面板右上角 **设置 → 语言** 切换。下文截图使用演示数据。

## 手机预览

| Agent | 模型 | 资源库 |
| :---: | :---: | :---: |
| <a href="docs/agent-mobile.png"><img src="docs/agent-mobile.png" width="260" alt="手机端 Agent：接入开关、模型和思考等级"></a> | <a href="docs/models-mobile.png"><img src="docs/models-mobile.png" width="260" alt="手机端模型：按供应商分组的模型列表、搜索与收藏"></a> | <a href="docs/library-mobile.png"><img src="docs/library-mobile.png" width="260" alt="手机端资源库：Skills、MCP、指令和上下文工具"></a> |

## 安装前准备

在 **运行 Paseo daemon 的那台主机** 上操作，并使用启动 daemon 的同一个系统账户。

| 项目 | 要求 |
| --- | --- |
| Paseo | 0.21.5 或更新版本，并且已经打开插件功能 |
| 插件开关 | Paseo **设置 → Plugins → Enable plugins**。这是该主机上所有插件的总开关 |
| 命令行 | 主机上能运行 `paseo`，并且 `paseo plugin ls` 能连上当前 daemon |
| Agent | 需要接入的 CLI 已安装，并且 daemon 的 `PATH` 能找到它们，例如 `pi`、`claude`、`codex` |
| 网络 | 下载 Release 时需要能访问 GitHub；之后模型请求走你配置的供应商地址 |
| 端口 | 本机 `127.0.0.1:8888` 空闲。网关默认只监听这个地址 |

请用 **Release 压缩包** 安装。仓库源码里的解析模块依赖尚未打包，直接 `git clone` 或 `paseo plugin add git:...` 不能当作日常安装方式。

## 安装

### 1. 下载并校验

把下面命令里的版本号换成 [最新 Release](https://github.com/Holin-ai/paseo-magpie-manager/releases/latest) 中的文件名。当前是 `v0.5.0`。

```bash
mkdir -p "$HOME/paseo-plugins"
cd "$HOME/paseo-plugins"

curl -fL -o paseo-magpie-manager-v0.5.0.tar.gz \
  https://github.com/Holin-ai/paseo-magpie-manager/releases/download/v0.5.0/paseo-magpie-manager-v0.5.0.tar.gz
curl -fL -o paseo-magpie-manager-v0.5.0.tar.gz.sha256 \
  https://github.com/Holin-ai/paseo-magpie-manager/releases/download/v0.5.0/paseo-magpie-manager-v0.5.0.tar.gz.sha256
```

Linux：

```bash
sha256sum -c paseo-magpie-manager-v0.5.0.tar.gz.sha256
```

macOS：

```bash
shasum -a 256 -c paseo-magpie-manager-v0.5.0.tar.gz.sha256
```

校验输出应为 `OK`。不一致时不要继续安装，重新下载。

### 2. 解压到固定目录

```bash
tar -xzf paseo-magpie-manager-v0.5.0.tar.gz
```

解压后应得到：

```text
~/paseo-plugins/paseo-magpie-manager/
  paseo-plugin.json
  index.client.tsx
  index.server.ts
  client/  server/  shared/
```

Paseo 会一直从这个目录加载插件。装好后不要删、不要改名、不要挪走。压缩包可以删。

### 3. 安装到 Paseo

```bash
paseo plugin install "$HOME/paseo-plugins/paseo-magpie-manager"
paseo plugin ls paseo-magpie-manager
```

也可以在 Paseo **设置 → Plugins** 的 Plugin source 里填这个目录的绝对路径，再点 Install plugin。

`paseo plugin ls` 里状态应为 `running`，Enabled 为 yes。然后：

1. 打开 Paseo，确认当前看的就是刚安装的那台主机。
2. 在左侧边栏点 **Magpie**。
3. 或按 `Ctrl+K` / `⌘K`，搜索 **Magpie**。

侧边栏没有 Magpie 时，先看 [常见问题](#常见问题)。

## 第一次使用

按这个顺序做，做完就能在 Paseo 里用自己的模型开对话。

1. **添加供应商**  
   打开 **模型 → 供应商 → ＋ 添加供应商**。可选预设，或选自定义中转。填写名称、Base URL、API 密钥。协议要和目标 Agent 一致，例如 Claude Code 用 Anthropic 兼容，Codex 常用 OpenAI Responses 或 OpenAI 兼容。点 **获取模型**，勾选要用的模型，保存。  
   **测试所选协议** 会向供应商发一条很短的请求，可能产生费用。

2. **确认网关已运行**  
   打开 **模型 → 网关**。应显示运行中，地址为 `http://127.0.0.1:8888`。若提示端口被占用，先停掉占用 8888 的旧进程，再回到面板点刷新。插件不会自动停掉别的服务。

3. **接入 Agent**  
   回到 **Agent**，打开目标 Agent 右侧开关。状态变为 **已接入** 后，点 **模型** 和 **思考等级** 选好当前值。可以只接入其中一个 Agent。

4. **新开对话**  
   接入只作用于之后从 Paseo 打开的交互会话。请新开一个对应 Agent 的会话，再选 Magpie 提供的模型。已经开着的旧会话、以及你在系统终端里直接运行的 CLI，仍走原来的配置。

5. **需要时再配资源和脱敏**  
   技能、MCP、指令在 **资源库**。密钥和个人信息脱敏在 **脱敏**，默认关闭。

## 面板说明

桌面端用顶部导航，手机端用底部导航。右上角 **刷新** 重新读取当前页；垃圾桶打开回收站；齿轮打开设置。

### Agent

每张卡片对应一个已在主机上找到的 Agent。找不到某个 CLI 时，先确认它已安装，并且 Paseo daemon 的 `PATH` 能执行它，再点刷新。

- 开关：接入或断开 Magpie。断开前会确认。断开后，该 Agent 不再使用插件发布的模型目录。
- **模型** / **思考等级**：改当前选择。
- **资源** / **会话**：跳到该 Agent 的资源库或会话页。
- **设置**：查看该 Agent 的更多字段。
- **路由组**：把多个供应商的模型收成一个入口，可按顺序、轮转、权重等方式转发。点 **＋ 添加路由组** 新建。

### 模型

三个子页：

| 子页 | 做什么 |
| --- | --- |
| 供应商 | 添加、编辑、启用或停用供应商，查看余额。密钥保存在本机插件目录，编辑时留空表示保留原密钥。 |
| 全部模型 | 按供应商浏览、搜索、收藏模型。 |
| 网关 | 查看是否在运行、当前地址、模型数量和最近请求。可复制地址。 |

同一地址同一时间只能有一个网关。默认只监听 `127.0.0.1`，本机 Agent 可以直接用。

### 资源库

先选 Agent 过滤，再进具体分类。手机上部分分类在 **更多** 里。

| 分类 | 做什么 |
| --- | --- |
| Skills | **本机技能** 查看主机上已有技能；**待导入** 把扫到的技能拷进插件库；**技能库** 里勾选目标 Agent，再点 **应用更改**。关掉面板会丢掉尚未提交的勾选。 |
| MCP | 添加 stdio / HTTP / SSE 服务，保存后分发到支持 MCP 的 Agent。命令只保存，不会在面板里执行。 |
| 指令 | 写一套共享指令，打开目标 Agent 的开关后分发。插件只改自己写入的标记区间。 |
| 子代理 / Hooks | 编辑后分发到支持这些能力的 Agent。 |
| RTK | 需要主机上已经装好 RTK。面板只开关插件目录里的钩子或扩展，不会替你安装或替换 RTK 程序。改完后重启对应 Agent。 |

### 会话

默认列出插件私有目录里的 Claude、Pi、Codex 会话。要看系统终端里的历史，打开 **读取本机会话**。本机历史只读，每个 Agent 最多显示最近 200 个，单个会话文件上限 32 MiB。

- **继续**：复制继续命令，到对应主机的终端里执行。
- **换 Agent 继续**：选目标 Agent。需要转换时会导出对话并生成新命令，原会话保留。
- **删除**：移入回收站，可恢复。右上角垃圾桶可恢复或永久删除；超过 3 天的条目会自动清除。
- Claude Code 项目在符合条件时可做 **迁移项目会话**：先关闭相关会话，预览路径和数量后再确认。

**网关对话** 默认不保存正文。打开 **记录网关对话** 后，只保留最近请求的提问和回复，写入前会做脱敏。

### 用量

查看今天 / 7 天 / 30 天 / 全部的请求、Token、已知费用和失败次数，以及排行和请求日志。统计来自本插件网关，不会去拉供应商的历史账单。

**用量 → 请求日志 → 删除日志** 会先备份 `usage.jsonl`，再清空日志并重置统计，不能撤销。

### 脱敏

只处理经过本插件网关的请求正文。可分别打开 **脱敏密钥** 和 **脱敏个人信息**，在 **试一试** 里用虚构文本预览。命中的值会先换成占位符，回复里再还原。规则可能漏检，图片和二进制内容无法保证遮盖。不要把真实密钥贴进预览框以外的地方，也不要分享插件数据目录。

### 设置

可改外观（跟随 Paseo / 浅色 / 深色）和语言。这里也会提示：接入只影响之后从 Paseo 打开的交互会话，终端里的日常 CLI 配置保持不变。

## 更新

目录安装的插件按下面做。先等正在跑的对话结束。

1. 下载新版本压缩包并校验。
2. 备份当前目录，例如 `~/paseo-plugins/paseo-magpie-manager`。
3. 用新版本文件替换该目录内容，**路径保持不变**。
4. 运行：

```bash
paseo plugin reload paseo-magpie-manager
paseo plugin ls paseo-magpie-manager
```

如果安装时用的不是上面的目录，把路径换成你当初 `paseo plugin install` 的那个目录。

供应商、接入状态和面板偏好在数据目录里，替换插件目录不会清掉它们。

## 移除

1. 在 **Agent** 页断开已经接入的 Agent。
2. 运行：

```bash
paseo plugin remove paseo-magpie-manager
```

3. 确认不再需要后，可以删除插件目录 `~/paseo-plugins/paseo-magpie-manager`。
4. 数据目录默认是 `~/.local/share/paseo-magpie-manager/`。里面有供应商密钥、会话和用量。只有确定不用这些数据时再删。

移除插件不会改你在系统终端里原来的 Claude、Pi、Codex 配置。

## 数据放在哪里

| 内容 | 位置 |
| --- | --- |
| 插件程序 | 你安装时指定的目录，例如 `~/paseo-plugins/paseo-magpie-manager` |
| 供应商、路由、面板偏好、用量 | `~/.local/share/paseo-magpie-manager/` |
| 接入后的 Agent 私有配置和会话 | 上述数据目录中的 `home/` |

请限制该数据目录的权限。配置和日志里可能有密钥或对话内容。不要把整个目录打包发给别人，也不要提交到 Git。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| `paseo plugin ls` 看不到插件，或侧边栏没有 Magpie | 确认 Enable plugins 已打开；当前客户端选中的是安装插件的那台主机；`paseo plugin ls paseo-magpie-manager` 为 `running`。仍没有时运行 `paseo plugin logs paseo-magpie-manager` 看加载错误。 |
| 安装时报找不到目录或入口 | 确认路径指向解压后的 `paseo-magpie-manager` 目录，并且里面有 `paseo-plugin.json`。路径用绝对路径。 |
| 从 Git 安装失败，或提示缺少模块 | 改用 Release 压缩包。源码仓库不是给最终用户直接安装的发行包。 |
| 面板能打开，但网关未运行 | 看 **模型 → 网关** 的错误。最常见的是 `8888` 已被占用。插件不会结束占用该端口的其他进程。 |
| Agent 列表是空的，或少了某个 CLI | 在 daemon 用户下执行对应命令，确认能找到。装好后回面板点刷新。 |
| 已经接入，对话仍是原来的模型 | 接入后要新开 Paseo 会话。旧会话和系统终端不受这次接入影响。 |
| 模型请求失败 | 检查供应商是否启用、密钥是否有效、协议是否和 Agent 匹配。可在供应商页做协议检测。 |
| 会话页是空的 | 先确认该 Agent 已接入。要看终端历史，打开 **读取本机会话**。 |
| 更新后还是旧界面 | 确认替换的是当初安装的那个目录，然后执行 `paseo plugin reload paseo-magpie-manager`。 |

插件在 daemon 用户权限下运行，能读会话、改本机 Agent 配置、转发模型请求。只装在你信任的主机上。不要把 `8888` 暴露到公网，也不要公开供应商密钥或数据目录。

## 开发

源码用于开发和测试，不是最终用户的安装包。建议 Node.js 22 或更新版本。

```bash
npm ci
npm run typecheck
npm test
npm run package
```

`npm run package` 会生成 `dist/paseo-magpie-manager-v0.5.0.tar.gz`。测试范围见 [docs/verification.md](docs/verification.md)。许可与第三方声明见 [LICENSE](LICENSE) 和 `licenses/`。

面板交互参考了 Magpie 管理界面。额度读取按 Magpie 的规则在本插件内实现，运行时不调用 Magpie 可执行文件。
