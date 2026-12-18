#!/usr/bin/env bash
# SC1. Abrir ventas en Contabo con Supabase y PM2 tras comprobar el piloto. No crear cobros.
set -Eeuo pipefail
umask 077
root="$HOME/htdocs"
app="$root/soft-lingerie.com"
stage="$app.apertura"
backup="$app.pre-apertura"
worker=soft-lingerie-davipay
cd "$stage"
[[ "$PWD" == "$stage" && ! -L "$stage" && ! -L "$app" && ! -e "$backup" ]]
[[ "$(git rev-parse HEAD)" == "${1:?Falta el commit autorizado}" ]]
[[ "$(git -C "$app" rev-parse HEAD)" == 952656fdd8197db9e8c7a833a6e63ccfaa70984f ]]
[[ -f "$app/.env" && -d "$app/uploads" && ! -e .env && ! -e uploads ]]
cp "$app/.env" .env
chmod 600 .env
cp -a "$app/uploads" uploads
npm ci --include=dev --no-audit --no-fund
npx pm2 describe "$worker" >/dev/null
# Comprobar la venta conciliada antes de retirar la configuración de piloto del clon.
NODE_ENV=production NODE_PATH="$PWD/node_modules/next/dist/compiled" \
  node --env-file=.env --conditions=react-server --import tsx scripts/verify-davipay-pilot.ts --check "$2"
sed -i -E '/^[[:space:]]*(export[[:space:]]+)?DAVIPAY_(ADMIN_PREVIEW|PILOT_UNTIL|PUBLIC_SALES)[[:space:]]*=/d' .env
printf '\nDAVIPAY_ADMIN_PREVIEW=false\nDAVIPAY_PUBLIC_SALES=true\n' >> .env
npm run build
site_state() {
  NODE_ENV=production NODE_PATH="$PWD/node_modules/next/dist/compiled" \
    node --env-file=.env --conditions=react-server --import tsx scripts/davipay-store.ts "$1"
}
site_state check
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
curl -fsS --max-time 12 "$site/api/checkout/provider" | grep -q '"provider":"smart".*"live":true'
kill -0 "$(cat .next/davipay-worker.pid)"
npx pm2 save
trap - ERR
git log -1 --oneline
# Tras la apertura conservar siempre la versión capaz de conciliar facturas públicas.
close_store() {
  trap - ERR
  echo 'Falló la comprobación pública. Restableciendo mantenimiento.'
  site_state close || { echo 'Revisar mantenimiento de inmediato desde el panel.'; exit 1; }
  exit 1
}
trap close_store ERR
site_state open
sleep 6
curl -fsS --max-time 15 "$site/api/site-status" | grep -q '"enabled":false.*"configured":true'
for path in / /carrito /checkout; do
  test "$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}' "$site$path")" = 200
done
kill -0 "$(cat .next/davipay-worker.pid)"
trap - ERR
echo 'Tienda abierta. DaviPay live, inicio, carrito, checkout y lector verificados.'
