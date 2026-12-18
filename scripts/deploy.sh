#!/usr/bin/env bash
# SC1. Desplegar main en Contabo con Git, Node, flock y PM2. Solo usuario soft-lingerie.
# Conservar mantenimiento, credenciales, imágenes y respaldos. No aplicar SQL ni crear pagos.
set -Eeuo pipefail
umask 077
root="$HOME/htdocs"
app="$root/soft-lingerie.com"
site=https://soft-lingerie.com
worker=soft-lingerie-davipay
repo=https://github.com/juandaCbr/soft_lingerie-app.git
exec 9>"$root/.soft-deploy.lock"
flock -n 9 || { echo 'Ya hay otro despliegue.'; exit 1; }
cd "$app"
[[ "$(id -un)" == soft-lingerie && ! -L "$app" && -f .env && -d uploads && ! -L uploads ]]
[[ "$(git branch --show-current)" == main && "$(git remote get-url origin)" == "$repo" ]]
git diff --exit-code --quiet HEAD --
old=$(git rev-parse HEAD)
git fetch --no-tags origin refs/heads/main:refs/remotes/origin/main
target=$(git rev-parse origin/main)
git merge-base --is-ancestor "$old" "$target"
if [[ "$old" == "$target" ]]; then
  echo 'main ya está actualizada. Sin reinicios.'
  exit 0
fi

# No heredar el bloqueo en los procesos de PM2. Validar el estado público antes de cambiar.
pm() { npx pm2 "$@" 9>&-; }
state() {
  curl -fsS --max-time 12 "$site/api/site-status" | node -e '
    const s=JSON.parse(require("fs").readFileSync(0,"utf8"));
    if (!s.configured || typeof s.enabled!=="boolean") process.exit(1);
    console.log(s.enabled)'
}
health() {
  curl -fsS --max-time 12 "$site/api/checkout/provider" | node -e '
    const p=JSON.parse(require("fs").readFileSync(0,"utf8"));
    if (p.provider!=="smart" || p.live!==true || p.simulation!==false) process.exit(1)'
  [[ "$(state)" == "$paused" ]]
  if [[ "$paused" == true ]]; then
    curl -fsSI --max-time 12 "$site/checkout" | grep -qi '^location: /mantenimiento'
  else
    for path in / /carrito /checkout; do
      [[ "$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}' "$site$path")" == 200 ]]
    done
  fi
}
pm describe soft-lingerie >/dev/null
pm describe "$worker" >/dev/null
paused=$(state)
health
release=$(mktemp -d "$root/soft-backup-$(date +%Y%m%d-%H%M%S)-XXXXXXXX")
stage="$release/nueva"
backup="$release/anterior"
echo "Respaldo previsto en $backup"
git clone --single-branch --branch main "$repo" "$stage"
cd "$stage"
[[ "$(git rev-parse HEAD)" == "$target" && ! -e .env && ! -L .env && ! -e uploads && ! -L uploads ]]
cp "$app/.env" .env
chmod 600 .env
npm ci --include=dev --no-audit --no-fund
npm run build
cmp .env "$app/.env"
[[ -f scripts/davipay-worker.sh && "$(git -C "$app" rev-parse HEAD)" == "$old" ]]
git -C "$app" diff --exit-code --quiet HEAD --
paused=$(state)

# Si el sitio recibió imágenes nuevas, conservarlas al volver y guardar las anteriores aparte.
recover() {
  trap - EXIT INT TERM
  echo "Falló la activación. Recuperando $old"
  cd "$root"
  if [[ -d "$backup" ]]; then
    if [[ -d "$app" ]]; then
      cd "$app"
      pm stop soft-lingerie || true
      cd "$root"
      mv -T "$app" "$release/fallida"
      mv -T "$backup/uploads" "$release/uploads-originales"
      mv -T "$release/fallida/uploads" "$backup/uploads"
    fi
    mv -T "$backup" "$app"
  fi
  cd "$app"
  pm restart "$worker" --update-env
  pm restart soft-lingerie --update-env
  pm save
  exit 1
}
cd "$app"
trap recover EXIT
trap 'exit 1' INT TERM
pm stop "$worker"
pm stop soft-lingerie
cp -a uploads "$stage/uploads"
cd "$root"
mv -T "$app" "$backup"
mv -T "$stage" "$app"
cd "$app"
pm restart "$worker" --update-env
pm restart soft-lingerie --update-env
for i in {1..30}; do
  [[ -s .next/davipay-worker.pid ]] && break
  sleep 1
done
grep -qx live .next/davipay-worker.mode
pid=$(cat .next/davipay-worker.pid)
[[ "$pid" =~ ^[1-9][0-9]*$ ]]
kill -0 "$pid"
sleep 7
health
kill -0 "$pid"
pm save
trap - EXIT INT TERM
git log -1 --oneline
echo "Despliegue verificado. Respaldo en $backup"
