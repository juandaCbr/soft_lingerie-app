#!/usr/bin/env bash
# SC1. Arrancar el lector de Supabase con Node y tsx bajo PM2. Variables privadas solo desde el VPS.
set -eu
cd "$(dirname "$0")/.."
export NODE_ENV=production NODE_PATH="$PWD/node_modules/next/dist/compiled"
exec node --env-file=.env --conditions=react-server --import tsx scripts/davipay-worker.ts "$@"
