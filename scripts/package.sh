#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
stage=$(mktemp -d "$PWD/dist/.stage.XXXXXXXX")
trap 'node -e '\''require("node:fs").rmSync(process.argv[1],{recursive:true,force:true})'\'' "$stage"' EXIT
pkg="$stage/paseo-magpie-manager"
mkdir "$pkg"
cp -R README.md docs LICENSE licenses client server shared index.client.tsx index.server.ts paseo-plugin.json icon.png "$pkg/"
node -e 'const {scripts,devDependencies,...pkg}=require("./package.json");console.log(JSON.stringify(pkg,null,2))' >"$pkg/package.json"
for dep in re2js smol-toml yaml jsonc-parser; do cp node_modules/"$dep"/LICENSE* "$pkg/licenses/$dep.txt"; done
node_modules/.bin/esbuild server/parsers.ts --bundle --platform=node --main-fields=module,main --format=esm --target=node22 --minify --outfile="$pkg/server/parsers.ts"
name="paseo-magpie-manager-v$(node -p 'require("./package.json").version').tar.gz"
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C "$stage" -czf "dist/$name" paseo-magpie-manager
(cd dist && sha256sum "$name" > "$name.sha256" && wc -c "$name")
