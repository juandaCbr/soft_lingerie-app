#!/usr/bin/env bash
# SC1. Compra administrativa única de $7.500 COP en Contabo. Requiere cola, PM2 y mantenimiento.
# No abre DaviPay ni cobra. El plazo limita la creación de la sesión, nunca el procesamiento posterior.
set -Eeuo pipefail
umask 077
root="$HOME/htdocs"
app="$root/soft-lingerie.com"
stage="$app.piloto"
backup="$app.pre-piloto"
worker=soft-lingerie-davipay
cd "$stage"
[[ "$PWD" == "$stage" && ! -L "$stage" && ! -L "$app" && ! -e "$backup" ]]
[[ "$(git rev-parse HEAD)" == "${1:?Falta el commit autorizado}" ]]
[[ "$(git -C "$app" rev-parse HEAD)" == e4ec848b86c75fabf1dd49643c97e254433fcfee ]]
[[ -f "$app/.env" && -d "$app/uploads" && ! -e .env && ! -e uploads ]]
cp "$app/.env" .env
chmod 600 .env
cp -a "$app/uploads" uploads
npm ci --include=dev --no-audit --no-fund
npx pm2 describe "$worker" >/dev/null
bash scripts/davipay-worker.sh --check
npm run build

# Solo cambiar el clon. La aplicación y el lector usan la misma configuración privada.
sed -i -E '/^[[:space:]]*(export[[:space:]]+)?DAVIPAY_(PAYMENT_MODE|PILOT_UNTIL)[[:space:]]*=/d' .env
until_s=$(($(date +%s) + 1800))
printf '\nDAVIPAY_PAYMENT_MODE=live\nDAVIPAY_PILOT_UNTIL=%s000\n' "$until_s" >> .env
bash scripts/davipay-worker.sh --check --pilot
cd "$root"
mv "$app" "$backup"
mv "$stage" "$app" || { mv "$backup" "$app"; exit 1; }
rollback() {
  trap - ERR
  echo 'Falló el arranque. Se restaura la versión de prueba. No pagar.'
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
curl -fsS --max-time 12 "$site/api/checkout/provider" | grep -q '"pilot":true'
kill -0 "$(cat .next/davipay-worker.pid)"
npx pm2 save
trap - ERR
git log -1 --oneline
TZ=America/Bogota date -d "@$until_s" '+Compra administrativa habilitada hasta %H:%M:%S Colombia. Una sesión de $7.500 COP.'
