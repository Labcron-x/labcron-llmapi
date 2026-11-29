#!/usr/bin/env bash
# Arranca Labcron (servidor en :3001 + panel) con el Node 22 portátil.
export PATH="$HOME/.labcron-node/node-v22.23.5-win-x64:$PATH"
cd "$(dirname "$0")" && exec npm run dev
