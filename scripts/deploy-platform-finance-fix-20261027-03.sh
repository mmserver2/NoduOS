#!/usr/bin/env bash
set -Eeuo pipefail

previous=/opt/noduos/releases/platform-finance-asaas-20261026-02/app
release=/opt/noduos/releases/platform-finance-asaas-20261027-03/app
backup=/opt/noduos/backups/platform-finance-asaas-20261027-03
cutover=0

if [[ $EUID -ne 0 ]]; then
  echo 'Execute com sudo.' >&2
  exit 1
fi
if [[ $(readlink -f /opt/noduos/current) != "$previous" ]]; then
  echo 'A versão ativa mudou; implantação interrompida.' >&2
  exit 1
fi
for file in modules/condo-finance/platform-finance.mjs apps/web/dist/index.html; do
  test -s "$release/$file" || { echo "Arquivo ausente: $file" >&2; exit 1; }
done
test -n "$(find "$release/apps/web/dist/assets" -maxdepth 1 -type f -name 'index-*.js' -size +1c -print -quit)" || { echo 'Pacote web ausente.' >&2; exit 1; }

rollback() {
  local result=$?
  trap - ERR
  if [[ $cutover -eq 1 ]]; then
    ln -s "$previous" /opt/noduos/current.finance-fix-rollback
    mv -Tf /opt/noduos/current.finance-fix-rollback /opt/noduos/current
    systemctl restart noduos-api.service || true
    echo 'Versão anterior restaurada.' >&2
  fi
  exit "$result"
}
trap rollback ERR

install -d -m 750 "$backup"
printf '%s\n' "$(date --iso-8601=seconds) financial-ui-and-webhook-diagnostics" > "$backup/release-note.txt"

ln -s "$release" /opt/noduos/current.finance-fix-next
mv -Tf /opt/noduos/current.finance-fix-next /opt/noduos/current
cutover=1
systemctl restart noduos-api.service

for attempt in {1..10}; do
  if curl --silent --fail --max-time 3 "http://127.0.0.1:${NODUOS_API_PORT:-4100}/ready" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done
curl --silent --show-error --fail --max-time 3 "http://127.0.0.1:${NODUOS_API_PORT:-4100}/ready" >/dev/null
asset=$(find "$release/apps/web/dist/assets" -maxdepth 1 -type f -name 'index-*.js' -printf '%f\n' | head -n1)
curl --silent --show-error --fail --max-time 7 "https://nodeos.com.br/assets/$asset" >/dev/null
test "$(readlink -f /opt/noduos/current)" = "$release"
echo "Publicado: $release"
echo "Nota de retorno: $backup/release-note.txt"
