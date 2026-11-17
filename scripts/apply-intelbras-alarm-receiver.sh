#!/usr/bin/env bash
set -euo pipefail
cd /opt/noduos/current
set -a
. /etc/noduos/runtime.env
set +a
runuser -u postgres --preserve-environment -- /usr/bin/node scripts/migrate-runtime.mjs apply
install -o root -g root -m 0644 infra/systemd/noduos-alarm-receiver.service /etc/systemd/system/noduos-alarm-receiver.service
systemctl daemon-reload
systemctl enable --now noduos-alarm-receiver.service
systemctl restart noduos-api.service
systemctl is-active noduos-api.service
systemctl --no-pager --full status noduos-alarm-receiver.service
