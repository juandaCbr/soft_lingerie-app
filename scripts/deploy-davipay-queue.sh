#!/usr/bin/env bash
# SC1. Instalar la cola en Contabo tras aplicar el SQL. Solo test, con mantenimiento, Node 22 y PM2.
# Ejecutar desde el clon nuevo. Conservar directorios anteriores y no tocar otros procesos.
set -Eeuo pipefail
umask 077
root="$HOME/htdocs"
app="$root/soft-lingerie.com"
stage="$app.cola"
backup="$app.pre-cola"
worker=soft-lingerie-davipay
cd "$stage"
[[ "$PWD" == "$stage" && ! -L "$stage" && ! -L "$app" && ! -e "$backup" ]]
[[ "$(git rev-parse HEAD)" == "${1:?Falta el commit autorizado}" ]]
[[ "$(git -C "$app" rev-parse --short=7 HEAD)" == 9c112bf ]]
[[ -f "$app/.env" && -d "$app/uploads" && ! -e .env && ! -e uploads ]]
if npx pm2 describe "$worker" >/dev/null 2>&1; then
  echo "Ya existe $worker. Revisar PM2 antes de continuar."
  exit 1
fi
cp "$app/.env" .env
chmod 600 .env
sed -i '/^DAVIPAY_QUEUE_ENABLED=/d' .env
printf '\nDAVIPAY_QUEUE_ENABLED=true\n' >> .env
cp -a "$app/uploads" uploads
npm ci --include=dev --no-audit --no-fund
bash scripts/davipay-worker.sh --check
npm run build
bash scripts/davipay-worker.sh --check

cd "$root"
mv "$app" "$backup"
mv "$stage" "$app" || { mv "$backup" "$app"; exit 1; }
rollback() {
  trap - ERR
  echo 'No se completó el arranque. Restaurando la aplicación anterior.'
  cd "$app"
  npx pm2 delete "$worker" >/dev/null 2>&1 || true
  cd "$root"
  mv "$app" "$stage"
  mv "$backup" "$app"
  cd "$app"
  npx pm2 restart soft-lingerie --update-env
  npx pm2 save
  exit 1
}
trap rollback ERR
cd "$app"
npx pm2 start scripts/davipay-worker.sh --interpreter bash --name "$worker" --cwd "$app" --kill-timeout 30000
for i in {1..20}; do
  [[ -s .next/davipay-worker.pid ]] && break
  sleep 1
done
test -s .next/davipay-worker.pid
kill -0 "$(cat .next/davipay-worker.pid)"
npx pm2 restart soft-lingerie --update-env
sleep 7
curl -fsS --max-time 12 https://soft-lingerie.com/api/checkout/provider | grep -q '"provider":"smart"'
curl -fsSI --max-time 12 https://soft-lingerie.com/checkout | grep -qi '^location: /mantenimiento'
kill -0 "$(cat .next/davipay-worker.pid)"
npx pm2 save
trap - ERR
git log -1 --oneline
echo 'Cola disponible. Smart Checkout en mantenimiento.'
