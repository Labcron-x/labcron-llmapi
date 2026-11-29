#!/usr/bin/env bash
# Arranca Labcron LLM (panel y API en http://localhost:3001). Usa Node 20-24: el del sistema si sirve,
# o el portátil de ~/.labcron-node. La primera vez compila. Para trabajar en el código: npm run dev
cd "$(dirname "$0")" || exit 1
v=$(node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/')
if [ -z "$v" ] || [ "$v" -lt 20 ] || [ "$v" -gt 24 ]; then
  for d in "$HOME"/.labcron-node/node-v2*/ "$HOME"/.labcron-node/node-v2*/bin/; do
    [ -x "$d/node" ] || [ -f "$d/node.exe" ] && { export PATH="${d%/}:$PATH"; break; }
  done
fi
[ -f server/dist/index.js ] || { npm install --no-audit --no-fund && npm run build; } || exit 1
cd server && exec node dist/index.js
