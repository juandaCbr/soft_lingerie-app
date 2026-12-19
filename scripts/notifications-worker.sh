#!/usr/bin/env bash
# Fase 3. Arranque privado para una instancia PM2 con Node y tsx. React Email requiere React DOM.
set -eu
cd "$(dirname "$0")/.."
export NODE_ENV=production TSX_TSCONFIG_PATH="$PWD/scripts/tsconfig.notifications.json"
exec node --env-file=.env --import tsx scripts/notifications-worker.ts
