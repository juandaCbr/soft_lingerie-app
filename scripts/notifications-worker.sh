#!/usr/bin/env bash
# Fase 2. Arranque privado para una instancia PM2 con Node y tsx. No activar sin validar el entorno.
set -eu
cd "$(dirname "$0")/.."
export NODE_ENV=production NODE_PATH="$PWD/node_modules/next/dist/compiled"
exec node --env-file=.env --conditions=react-server --import tsx scripts/notifications-worker.ts
