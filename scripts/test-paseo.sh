#!/bin/sh
set -eu
project=$(CDPATH='' cd -- "$(dirname "$0")/.." && pwd)
cd "$project"
npm run typecheck
: "${1:?请提供待测发行包}"
workspace=$(mktemp -d /tmp/paseo-ts-test.XXXXXXXX)
export HOME="$workspace"
export PASEO_HOME="$workspace/.paseo"
export PASEO_LISTEN="$workspace/daemon.sock"
export PASEO_RELAY_ENABLED=false
unset PASEO_HOST PASEO_SERVER PASEO_DAEMON_HOST PASEO_PASSWORD PASEO_WORKSPACE_ID PASEO_AGENT_ID PASEO_AGENT_CWD
if [ -n "${1:-}" ]; then
  tar -xf "$1" -C "$workspace"
  cd "$workspace/paseo-magpie-manager"
fi
mkdir -p "$PASEO_HOME" "$HOME/.config/magpie"
printf '%s\n' '{"original":true}' > "$HOME/.config/magpie/settings.json"
printf '%s\n' '{"pluginsEnabled":true}' > "$PASEO_HOME/config.json"
mkdir "$HOME/bin"
printf '#!/bin/sh\ntouch "%s/forbidden-cli"\nexit 1\n' "$HOME" > "$HOME/bin/magpie"
chmod +x "$HOME/bin/magpie"
export PATH="$HOME/bin:$PATH"
export MAGPIE_BIN="$HOME/bin/magpie"
export MAGPIE_ADDR=127.0.0.1:1
export MAGPIE_WEB_ORIGIN=http://127.0.0.1:1
paseo daemon run --home "$PASEO_HOME" >"$workspace/test.log" 2>&1 &
pid=$!
cleanup() {
  if [ "$?" != 0 ]; then tail -40 "$workspace/test.log"; fi
  kill "$pid" 2>/dev/null || true
  wait "$pid" || true
  node -e 'require("node:fs").rmSync(process.env.HOME, {recursive:true,force:true})'
}
trap cleanup EXIT
for i in $(seq 1 80); do
  if [ -S "$PASEO_LISTEN" ]; then break; fi
  sleep 0.25
done
test -S "$PASEO_LISTEN" || { echo "测试 daemon 启动失败"; exit 1; }
paseo plugin install "$PWD"
paseo plugin ls paseo-magpie-manager | grep -i running
if [ "${PI_ROUTE_TEST:-0}" = 1 ]; then
  node "$project/tests/paseo-pi.mjs"
fi
node "$project/tests/paseo-smoke.mjs"
(cd "$project" && npm run typecheck)
paseo plugin reload paseo-magpie-manager
node "$project/tests/paseo-smoke.mjs" return
paseo plugin remove paseo-magpie-manager
node -e 'const s=require("node:net").createServer(); s.listen(8888,"127.0.0.1",()=>s.close())'
test "$(cat "$HOME/.config/magpie/settings.json")" = '{"original":true}'
test ! -e "$HOME/forbidden-cli"
test ! -e "$HOME/.local/share/paseo-magpie-next"
echo 'PASS reload, remove, 8888 release, no Magpie CLI and no Next data'
