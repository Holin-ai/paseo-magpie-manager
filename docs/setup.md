# Magpie 插件安装与连接指南

Paseo 中显示的 **Magpie** 插件（注册 ID：`paseo-magpie-manager`）依赖同一台主机上的 Magpie 本体。Paseo 客户端通过插件访问主机上的管理 API。以下步骤在运行 Paseo daemon 的用户账户下操作一次，手机端不需要另装 Magpie。

## 已有 Magpie 服务

1. 运行 `magpie --version` 确认已安装 CLI。已启用 Web 管理服务的主机可保留原配置。若只有网关，需按 [Magpie 文档](https://usemagpie.ai/docs/start) 开启本机 Web 服务。
2. 确认管理 API 默认监听 `127.0.0.1:3430`。使用其他本机地址时，在 Paseo daemon 环境中设置 `MAGPIE_WEB_ORIGIN`，包括协议和端口，省略路径及末尾的 `/`。
3. 将服务正在使用的 `MAGPIE_WEB_KEY` 提供给 Paseo daemon。可使用 daemon 的环境变量，或按下方 Bash 示例输入已有密钥。使用文件时，插件会读取当前用户的 `~/.config/magpie/paseo-web-key`。已有正确文件的用户可跳过此步。

```bash
(
  set -e
  umask 077
  mkdir -p "$HOME/.config/magpie"
  read -r -s -p '输入现有的 Magpie Web 密钥，输入时不显示字符 ' web_key
  printf '\n'
  test -n "$web_key"
  printf '%s' "$web_key" > "$HOME/.config/magpie/paseo-web-key"
  chmod 600 "$HOME/.config/magpie/paseo-web-key"
)
```

密钥文件只放密钥本身。请勿在这里填入 GitHub 令牌或模型供应商的 API Key。修改插件端密钥文件后，已安装的插件可用 `paseo plugin reload paseo-magpie-manager` 重新加载。若改了 daemon 环境变量，需要让 daemon 重新加载环境。

## 首次安装 Magpie

### Linux 服务器

以下示例适用于使用 systemd 用户服务的 Linux 主机。需要 Bash、curl 和 OpenSSL。已有服务的用户请使用[已有 Magpie 服务](#已有-magpie-服务)一节，以免改动其他客户端正在使用的配置。

从 [Magpie 官方安装说明](https://usemagpie.ai/docs/start) 获取终端版本。也可以下载[官方发行包](https://github.com/yetone/magpie-releases/releases/latest)。

```bash
curl -fsSL https://usemagpie.ai/install.sh -o magpie-install.sh
less magpie-install.sh
sh magpie-install.sh --tui
export PATH="$HOME/.local/bin:$PATH"
magpie --version
```

以下命令配置仅监听本机的 Web 管理服务，生成一份本机密钥供两个服务共用。已有同名配置时会停止，请先确认原有服务设置。

```bash
(
  set -eC
  umask 077
  config="$HOME/.config/magpie"
  dropin="$HOME/.config/systemd/user/magpie.service.d"
  mkdir -p "$config" "$dropin"
  for file in "$config/paseo-web-key" "$config/paseo-web.env" "$dropin/10-paseo-key.conf"; do
    if test -e "$file"; then
      printf '已有配置，已停止 %s\n' "$file"
      exit 1
    fi
  done
  web_key="$(openssl rand -hex 32)"
  printf '%s' "$web_key" > "$config/paseo-web-key"
  printf 'MAGPIE_WEB_KEY=%s\n' "$web_key" > "$config/paseo-web.env"
  printf '[Service]\nEnvironmentFile=%%h/.config/magpie/paseo-web.env\n' > "$dropin/10-paseo-key.conf"
  magpie daemon install --web --addr 127.0.0.1:3430
  systemctl --user daemon-reload
  systemctl --user enable magpie.service
  systemctl --user restart magpie.service
  systemctl --user is-active magpie.service
)
```

看到 `active` 后返回[插件安装步骤](../README.md#安装)。如果主机退出登录就停止用户服务，请让管理员检查该用户的 systemd linger 设置。请勿分享 `magpie daemon status` 输出中的登录地址。

### macOS 和 Windows

请使用 [Magpie 官方安装说明](https://usemagpie.ai/docs/start) 完成安装，按系统对应的方式启用本机 Web 管理服务。通过 Paseo daemon 环境提供 `MAGPIE_WEB_KEY`，必要时设置 `MAGPIE_WEB_ORIGIN` 和 `MAGPIE_BIN`。上面的 systemd 命令仅适用于 Linux。

## 插件页与端口

社区插件（如 `example-plugin`）会起一个只监听 `127.0.0.1` 的页面服务。端口来自插件自己的选项，不来自 magpie web：

```bash
magpie plugin options <spec> '{"servicePort":3999}'   # 写死页面端口
magpie plugin options <spec>                          # 回读确认
```

不设 `servicePort` 时插件会落到 3430，正好撞上 magpie web；表现是 `magpie: listen tcp 127.0.0.1:3430: bind: address already in use` 并伴随 systemd 反复重启。重新安装或升级插件后如果网关又开始崩循环，先查这一项。

面板左侧的 **插件** 页读取 `magpie plugin ls` 与 `magpie plugin ls --json`，逐插件显示版本、开关、页面服务端口与探活结果、提供者登录态，并给出「打开插件页」入口。页面连不上时按钮置灰，只显示端口，不伪造入口。

## 验证连接

```bash
paseo plugin ls paseo-magpie-manager
paseo plugin logs paseo-magpie-manager
```

打开 Paseo 侧边栏的 **Magpie**。插件显示 `running` 代表插件已加载。打开 **模型 → 供应商** 确认列表可读取，再打开 **设置** 检查 Magpie 版本。管理接口和更新命令分别依赖 Web 服务与 CLI。

插件按 `MAGPIE_BIN`、`~/.local/bin/magpie`、系统 `PATH` 的顺序查找 CLI。若终端可用但面板无法读取版本，检查 Paseo daemon 的运行用户及其环境。排查问题时仅分享脱敏后的错误信息。
