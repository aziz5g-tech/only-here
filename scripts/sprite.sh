#!/bin/bash
# Puts the page and its Meko on a Fly.io Sprite. Run it again to update the code; what Meko holds is kept.
#   ORG=my-org ./scripts/sprite.sh            private URL (Fly.io login)
#   ORG=my-org OPEN=1 ./scripts/sprite.sh     public URL
# MODEL and DAY_LIMIT set the Gemini model and how many typed sentences it answers a day for everyone together.
# LABEL=... is the Sprite label your Gemini connector allows. Without a connector the example chats still work.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ORG:?Set ORG to your Fly.io organization slug}"
NAME="${NAME:-only-here}"
FLY="$(command -v fly || echo "$HOME/.fly/bin/fly")"
again() { for _ in 1 2 3 4 5 6 7 8; do "$@" && return 0; sleep 2; done; return 1; }
run() { "$FLY" sprites exec -o "$ORG" -s "$NAME" -- "$@"; }
[[ " $("$FLY" sprites list -o "$ORG" | tr -s "[:space:]" " ") " == *" $NAME "* ]] || "$FLY" sprites create -o "$ORG" --skip-console ${LABEL:+--label "$LABEL"} "$NAME"
tmp=$(mktemp -d); mkdir "$tmp/only-here"; cp -R bin src web scripts package.json "$tmp/only-here/"
printf 'export MODEL=%s DAY_LIMIT=%s\n' "${MODEL:-gemini-3.5-flash-lite}" "${DAY_LIMIT:-60}" > "$tmp/only-here/scripts/env"
COPYFILE_DISABLE=1 tar -C "$tmp" -cf "$tmp/only-here.tar" only-here
"$FLY" sprites file push -o "$ORG" -s "$NAME" "$tmp/only-here.tar" /tmp/only-here.tar
again run bash -c 'tar -xf /tmp/only-here.tar -C "$HOME" && chmod +x "$HOME/only-here/scripts/run.sh" && node -v'
"$FLY" sprites services register -o "$ORG" -s "$NAME" http --port 8080 -- /home/sprite/only-here/scripts/run.sh
"$FLY" sprites services restart -o "$ORG" -s "$NAME" http
[ -z "${OPEN:-}" ] || "$FLY" sprites config update -o "$ORG" "$NAME" --url-auth public
"$FLY" sprites info -o "$ORG" "$NAME" | grep -oE 'https://[A-Za-z0-9.-]+\.sprites\.app' | head -1
