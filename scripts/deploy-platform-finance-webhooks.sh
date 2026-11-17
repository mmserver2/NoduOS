#!/usr/bin/env bash
set -Eeuo pipefail
previous=/opt/noduos/releases/platform-finance-20261026-01/app
release=/opt/noduos/releases/platform-finance-asaas-20261026-02/app
backup=/opt/noduos/backups/platform-finance-asaas-20261026-02
cutover=0
if [[ $EUID -ne 0 ]]; then echo 'Execute com sudo.' >&2; exit 1; fi
if [[ $(readlink -f /opt/noduos/current) != "$previous" ]]; then echo 'A versão ativa mudou; implantação interrompida.' >&2; exit 1; fi
for file in infra/migrations/046_platform_finance_webhooks.sql modules/condo-finance/platform-finance.mjs apps/web/dist/index.html apps/web/dist/assets/index-6WW24Fv9.css apps/web/dist/assets/index-0TyVl8D3.js;do test -s "$release/$file" || { echo "Arquivo ausente: $file" >&2; exit 1; };done
set -a
. /etc/noduos/runtime.env
set +a
node -e "const key=Buffer.from(process.env.FINANCE_SECRET_KEY||process.env.COWORK_PAYMENT_SECRET_KEY||'','base64');if(key.length!==32||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(process.env.NODUOS_PUBLIC_BASE_URL||''))process.exit(1)" || { echo 'Cofre ou endereço público indisponível; implantação interrompida.' >&2; exit 1; }
rollback(){ local result=$?;trap - ERR;if [[ $cutover -eq 1 ]];then ln -s "$previous" /opt/noduos/current.finance-webhook-rollback;mv -Tf /opt/noduos/current.finance-webhook-rollback /opt/noduos/current;systemctl restart noduos-api.service || true;echo 'Versão anterior restaurada; migração aditiva preservada.' >&2;fi;exit "$result"; }
trap rollback ERR
install -d -o postgres -g postgres -m 700 "$backup"
runuser -u postgres -- pg_dump --format=custom --file="$backup/noduos.dump" noduos
test -s "$backup/noduos.dump"
cd "$release"
runuser -u postgres -- env PGDATABASE=noduos /usr/bin/node scripts/migrate-runtime.mjs apply
ln -s "$release" /opt/noduos/current.finance-webhook-next
mv -Tf /opt/noduos/current.finance-webhook-next /opt/noduos/current
cutover=1
systemctl restart noduos-api.service
for attempt in 1 2 3 4 5 6 7 8 9 10;do if curl --silent --fail --max-time 3 "http://127.0.0.1:${NODUOS_API_PORT:-4100}/ready" >/dev/null 2>&1;then break;fi;sleep 2;done
curl --silent --show-error --fail --max-time 3 "http://127.0.0.1:${NODUOS_API_PORT:-4100}/ready" >/dev/null
curl --silent --show-error --fail --max-time 7 https://nodeos.com.br/assets/index-0TyVl8D3.js >/dev/null
test "$(readlink -f /opt/noduos/current)" = "$release"
echo "Publicado: $release"
echo "Backup: $backup/noduos.dump"
