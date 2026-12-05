#!/bin/bash
# Build and run in disposable exports, never in the user's Pi package directory.
set -eu -o pipefail
umask 077
[[ $(uname -s) == Darwin && -x /usr/bin/sandbox-exec ]] || { echo 'Requires macOS seatbelt. See docs/compatibility-and-release.md.' >&2; exit 2; }
[[ $# == 0 || ($# == 2 && $1 == --peer-snapshot) ]] || { echo 'Usage: bash replay-macos.sh [--peer-snapshot SNAPSHOT_DIR]' >&2; exit 2; }
root=$(cd "$(dirname "$0")/../.." && pwd -P)
base=5b8096edab688669522cf0000df0518d944a4823
pi=${BASELINE_PI_BIN:-$(mise which pi)}
node=$(node -p 'process.execPath')
lab=$(mktemp -d /tmp/pi-body-baseline.XXXXXX)
echo "Private scratch and logs: $lab (outside the working tree)"
mkdir -p "$lab"/{home,tmp,dev,prod,logs}
for d in dev prod; do git -C "$root" archive "$base" | tar -xf - -C "$lab/$d"; done
# Optional caller-supplied snapshot: copy only the named files. No .npmrc, auth,
# session, MCP, SSH, or other user data. Do not run hooks from the snapshot.
if [[ $# == 2 ]]; then
  mkdir "$lab/peers" "$lab/visual"
  for f in package.json package-lock.json; do cp "$2/$f" "$lab/peers/$f"; done
  for f in zentui.json theme.json; do cp "$2/$f" "$lab/visual/$f"; done
fi
base_policy='(version 1)(allow default)(deny file-write* (subpath (param "H")))(deny file-read* (subpath (string-append (param "H") "/.pi")) (subpath (string-append (param "H") "/.ssh")) (subpath (string-append (param "H") "/.config/gh")) (subpath (string-append (param "H") "/Library/Keychains")) (literal (string-append (param "H") "/.npmrc")))'
loop_policy='(deny network*)(allow network-inbound (local ip "localhost:*"))(allow network-outbound (remote ip "localhost:*"))(allow network-bind (local ip "localhost:*"))'
lab_run() {
  local policy=$1; shift
  env -i HOME="$lab/home" TMPDIR="$lab/tmp" PATH="$(dirname "$node"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" LANG=en_US.UTF-8 CI=true \
    PI_CODING_AGENT_DIR="$lab/home/.pi/agent" XDG_CACHE_HOME="$lab/home/.cache" XDG_CONFIG_HOME="$lab/home/.config" \
    npm_config_cache="$lab/npm-cache" npm_config_userconfig="$lab/empty-user.npmrc" npm_config_globalconfig="$lab/empty-global.npmrc" \
    npm_config_legacy_peer_deps=true npm_config_update_notifier=false npm_config_audit=false npm_config_fund=false \
    GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0 \
    /usr/bin/sandbox-exec -D "H=$HOME" -p "$base_policy$policy" "$@"
}
step() {
  local name=$1; shift
  if "$@" >"$lab/logs/$name.log" 2>&1; then printf 'PASS %s\n' "$name"; tail -n 3 "$lab/logs/$name.log";
  else printf 'FAIL %s; see %s/logs/%s.log\n' "$name" "$lab" "$name" >&2; return 1; fi
}
cd "$lab/dev"
lab_run '(deny network*)' "$pi" --version
lab_run '(deny network*)' node --version
step deps lab_run '' npm ci --ignore-scripts
step upstream lab_run '(deny network*)' npm test
step types lab_run '(deny network*)' npm run typecheck
step pack lab_run '(deny network*)' npm run check:pack
step installer lab_run '(deny network*)' npm run test:installer
step bench lab_run '(deny network*)' npm run bench
# Upstream verifier installs in a fresh directory; it needs registry metadata on a cold cache.
step tarball lab_run '' node tools/verify-pi-tarball.mjs
cd "$lab/prod"
step prod-deps lab_run '(deny network*)' npm install --offline --omit=dev --legacy-peer-deps --no-audit --no-fund
step native-png lab_run '(deny network*)' node -e 'const {Resvg}=require("@resvg/resvg-js");const b=new Resvg("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"4\" height=\"4\"/>").render().asPng();if(b.readUInt32BE(0)!==0x89504e47)process.exit(1);if(["tsx","@earendil-works/pi-tui","@earendil-works/pi-coding-agent","beautiful-mermaid"].some(n=>require("node:fs").existsSync("node_modules/"+n)))process.exit(2)'
wire=(node "$root/test/baseline/wire.mjs" --pi "$pi" --upstream "$lab/prod")
step wire lab_run "$loop_policy" "${wire[@]}"
step mermaid-pty lab_run '(deny network*)' python3 -B "$root/test/baseline/mermaid-pty.py" --pi "$pi" --upstream "$lab/prod"
if [[ -d $lab/peers ]]; then
  cd "$lab/peers"
  # Verify even transitive resolutions before allowing npm public-registry access.
  lab_run '(deny network*)' node -e 'const fs=require("node:fs"),p=require("./package.json"),l=require("./package-lock.json");if(p.scripts||p.workspaces||l.lockfileVersion!==3)throw Error("unreviewed snapshot");for(const [k,v] of Object.entries(l.packages)){if(!k)continue;const u=new URL(v.resolved);if(!k.startsWith("node_modules/")||v.link||u.origin!=="https://registry.npmjs.org"||u.username||u.password||u.search||!v.integrity)throw Error("unapproved resolution");}console.log("peer-lock sha256",require("node:crypto").createHash("sha256").update(fs.readFileSync("package-lock.json")).digest("hex"))'
  step peer-deps lab_run '' npm ci --ignore-scripts
  step wire-peers lab_run "$loop_policy" "${wire[@]}" --peers "$lab/peers" --visual "$lab/visual"
fi
# Only our mktemp children; on failure keep them for diagnosis. Raw results stay outside Git.
cd "$lab"
rm -rf -- "$lab/dev" "$lab/prod" "$lab/peers" "$lab/visual" "$lab/npm-cache" "$lab/home" "$lab/tmp"
printf 'Evidence: %s/logs\n' "$lab"
