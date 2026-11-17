#!/usr/bin/env bash
# Applies the schema change with the same runtime environment as NodeOS,
# then reloads the API only after the migration commits successfully.
set -euo pipefail

cd /opt/noduos/current
set -a
. /etc/noduos/runtime.env
set +a

# PostgreSQL uses peer authentication on the local socket.  The schema runner
# must therefore use the PostgreSQL service identity, not root (sudo).
runuser -u postgres --preserve-environment -- /usr/bin/node scripts/migrate-runtime.mjs apply
systemctl restart noduos-api
systemctl is-active --quiet noduos-api
echo "NodeOS LPR: evidências confirmadas ativadas."
