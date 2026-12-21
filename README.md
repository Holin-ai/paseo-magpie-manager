# Magpie · Paseo 插件

在 Paseo 桌面端和手机端管理同一台主机上的 **Pi、Codex、Claude Code**：切换模型、分发资源、继续会话并查看用量。

![桌面端英文界面：Pi、Codex 和 Claude Code 的接入状态、配置方案和今日用量](docs/desktop-en.png)

[手机预览](#手机预览) · [安装](#安装) · [下载安装包](https://github.com/Holin-ai/paseo-magpie-manager/releases/latest)

界面显示 **Magpie**，插件注册 ID 和 GitHub 仓库名均为 `paseo-magpie-manager`。面板沿用原管理面板的交互设计，后端使用 TypeScript，网关在 Paseo 插件进程内运行。发行包内已放入解析配置文件和正则表达式所需的 JavaScript。无需安装 Magpie、Go 或使用按架构区分的可执行文件。手机只需连接已配置好的 Paseo 主机。界面支持简体中文和 English，可在 **设置 → 语言** 切换。文中界面使用演示数据。

## 手机预览

| Agent | 模型 | 资源库 |
| :---: | :---: | :---: |
| <a href="docs/agent-mobile.png"><img src="docs/agent-mobile.png" width="260" alt="手机端 Agent：Pi、Codex 和 Claude Code 的接入与模型设置"></a> | <a href="docs/models-mobile.png"><img src="docs/models-mobile.png" width="260" alt="手机端模型：按供应商分组的模型列表、搜索与收藏"></a> | <a href="docs/library-mobile.png"><img src="docs/library-mobile.png" width="260" alt="手机端资源库：Skills 分发、MCP、指令与上下文工具入口"></a> |

## 安装和移除

在启用了插件的 Paseo 0.21.5 或以上主机上，将压缩包解压到持久目录。进入解压得到的 `paseo-magpie-manager` 目录，运行 `paseo plugin install "$PWD"`。保留该目录，Paseo 会直接从这里加载。运行 `paseo plugin ls paseo-magpie-manager` 查看状态。移除时使用 `paseo plugin remove paseo-magpie-manager`。

也可从 [Releases](https://github.com/Holin-ai/paseo-magpie-manager/releases/latest) 下载 `paseo-magpie-manager-v0.5.0.tar.gz`。

网关默认绑定 `127.0.0.1:8888`。同一地址只能运行一个网关。若 8888 已被占用，可查看面板，接入与转发需要先释放端口。插件不会停止已有服务，也不会自动接管已有的 Agent 配置。手动开启共享会监听所有 IPv4 网卡，远程访问需要调用密钥，请仅在可信网络使用。本机示例密钥仅适用于可信单用户主机。

## 数据与隐私

数据位于 `~/.local/share/paseo-magpie-manager/`，含私有的 `home/`、`data/` 和面板偏好。供应商密钥与 MCP 设置以本机文件保存，请保护此目录。配置文件和日志可能含敏感信息。本机技能、MCP 等扫描默认仅读取清单，主动导入技能会复制文件到插件库。接入操作作用于 Paseo 新开的交互式 Agent。其他终端不受接入配置影响。

Claude、Pi、Codex 接入后，插件从同一份模型清单生成私有配置，并通过 Paseo 配置接口把启用的供应商模型和路由组发布到对应 Agent 的模型目录。Pi 使用 `magpie-ts/<模型ID>`，Claude 与 Codex 使用 Magpie 模型 ID。接入期间，对应 Agent 的可见模型列表改为 Magpie 目录，避免 Magpie 原条目挡住插件里切换的模型。用户手动隐藏的 Magpie 模型保持隐藏。修改当前默认路由组的 ID 时，插件同步更新默认选择。

插件服务端启动时会校验私有目录。Paseo 客户端加载插件、打开已接入的交互会话和修改路由时，会自动校验并同步目录，无需打开面板。Agent 页「刷新」也可手动重试。断开接入会撤下插件发布的模型，并恢复接入前的可见模型列表。移除插件前请先断开。终端里的 Claude、Pi、Codex 配置不变。

会话页默认显示插件私有目录中的 Claude、Pi、Codex 会话，保留此前明确关闭的设置。按 Agent 开启「读取本机会话」后，另列宿主机最近 200 个会话，只读、不复制原文件。单个会话文件上限为 32 MiB。

「网关对话」默认不记录正文。开启后，每次成功的文本请求单独保存最近一条用户提问与回复，分别最多 65,536 个字符，保留最近 200 条，存放于 `home/.magpie-gateway/`。保存前执行密钥和个人信息匹配脱敏，仍应按敏感数据保护。关闭后停止新增，已保存的记录可单独删除。历史用量统计不含对话正文。

脱敏仅作用于本插件网关处理的请求正文。按需打开密钥脱敏或个人信息脱敏，建议先用虚构文本预览规则。匹配到的值仅在本次请求内保留，普通和流式回复会替换返回的占位符。命中记录显示类型和计数。请求头里的供应商认证信息按协议发送。规则可能漏检，图片和二进制内容无法保证遮盖。

## 来源

面板基于 Holin-ai/paseo-magpie-manager 及本地 Next 分支。额度读取按 yetone/magpie 的规则在本插件内独立实现：自定义余额地址、已知厂商主机接口、自定义中转的 `/v1/usage` 与 `/api/usage/token` 探测。运行时不调用 Magpie 可执行文件。许可及内置 JavaScript 依赖声明见 LICENSE 和 licenses 目录。测试范围和已知差异见 docs/verification.md。
