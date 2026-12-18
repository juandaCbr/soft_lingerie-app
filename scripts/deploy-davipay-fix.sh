#!/usr/bin/env bash
# SC1. Actualizar el piloto aprobado en Contabo con PM2. Conservar mantenimiento, plazo y factura.
set -Eeuo pipefail
umask 077
root="$HOME/htdocs"
app="$root/soft-lingerie.com"
stage="$app.verificacion"
backup="$app.pre-verificacion"
worker=soft-lingerie-davipay
cd "$stage"
[[ "$PWD" == "$stage" && ! -L "$stage" && ! -L "$app" && ! -e "$backup" ]]
[[ "$(git rev-parse HEAD)" == "${1:?Falta el commit autorizado}" ]]
[[ "$(git -C "$app" rev-parse HEAD)" == f7eeca31e40d5528a59530520820690347c39ba6 ]]
[[ -f "$app/.env" && -d "$app/uploads" && ! -e .env && ! -e uploads ]]
cp "$app/.env" .env
chmod 600 .env
cp -a "$app/uploads" uploads
npm ci --include=dev --no-audit --no-fund
npx pm2 describe "$worker" >/dev/null
verify() {
  NODE_ENV=production NODE_PATH="$PWD/node_modules/next/dist/compiled" \
    node --env-file=.env --conditions=react-server --import tsx scripts/verify-davipay-pilot.ts "$1" "$ref"
}
ref="$2"
verify --check
npm run build
cmp .env "$app/.env"
cd "$root"
mv "$app" "$backup"
mv "$stage" "$app" || { mv "$backup" "$app"; exit 1; }
rollback() {
  trap - ERR
  echo 'Falló el arranque. Se restaura la versión live anterior. No pagar.'
  cd "$root"
  mv "$app" "$stage"
  mv "$backup" "$app"
  cd "$app"
  npx pm2 restart "$worker" --update-env
  npx pm2 restart soft-lingerie --update-env
  npx pm2 save
  exit 1
}
trap rollback ERR
cd "$app"
npx pm2 restart "$worker" --update-env
for i in {1..25}; do
  [[ -s .next/davipay-worker.pid ]] && break
  sleep 1
done
test -s .next/davipay-worker.pid
kill -0 "$(cat .next/davipay-worker.pid)"
grep -qx live .next/davipay-worker.mode
npx pm2 restart soft-lingerie --update-env
sleep 7
site=https://soft-lingerie.com
curl -fsSI --max-time 12 "$site/checkout" | grep -qi '^location: /mantenimiento'
curl -fsS --max-time 12 "$site/api/checkout/provider" | grep -q '"provider":"smart"'
kill -0 "$(cat .next/davipay-worker.pid)"
npx pm2 save
trap - ERR
git log -1 --oneline
echo 'Despliegue listo en mantenimiento. Verificando el pago existente.'
verify --resolve
