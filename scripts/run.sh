#!/bin/bash
# Runs the page and its own local Meko on one Linux machine. Installs Meko the first time.
set -euo pipefail
cd "$(dirname "$0")/.."
[ ! -f scripts/env ] || . scripts/env
app="${XDG_DATA_HOME:-$HOME/.local/share}/meko/app/current/bin/meko"
meko="${MEKO_BIN:-$app}"
if [ ! -x "$meko" ]; then curl -fsSL https://mekodata.ai/install.sh | sh -s -- --no-service --non-interactive; fi
export PATH="$(dirname "$(readlink -f "$meko")"):$PATH" MEKO_CALL_HOME=false
ready() { [[ "$(meko status 2>&1)" == *'engine  ready'* ]]; }
ready || meko start
for _ in $(seq 40); do ready && break; sleep 1; done
ready || { echo "Meko's engine did not start"; exit 1; }
# On a Fly.io Sprite, a Gemini connector adds the key, so none is stored here.
if [ -z "${GEMINI_API_KEY:-}${GEMINI_BASE:-}" ] && [ -x /.sprite/bin/sprite-env ]; then
  GEMINI_BASE="$(/.sprite/bin/sprite-env connectors find gemini 2>/dev/null | grep -oE "https?://[^ \"',]+/v1/gateway/[^ \"',]+" | head -1 || true)"; export GEMINI_BASE
fi
export PORT="${PORT:-8080}"
exec node bin/only-here.js serve
