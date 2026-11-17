#!/usr/bin/env bash
set -Eeuo pipefail
release=$(cd "$(dirname "$0")/.." && pwd)
stage=noduos_finance_stage_20261026
scratch=/opt/noduos/releases/platform-finance-20261026-01/stage
created=0
if [[ $EUID -ne 0 ]]; then echo 'Execute com sudo.' >&2; exit 1; fi
cleanup(){ local result=$?;trap - EXIT;if [[ $created -eq 1 ]];then runuser -u postgres -- dropdb --if-exists --force "$stage" || true;fi;rm -f -- "$scratch/noduos.dump";exit "$result"; }
trap cleanup EXIT
install -d -o postgres -g postgres -m 700 "$scratch"
runuser -u postgres -- pg_dump --format=custom --file="$scratch/noduos.dump" noduos
runuser -u postgres -- createdb --template=template0 --owner=noduos_owner "$stage"
created=1
runuser -u postgres -- pg_restore --exit-on-error --dbname="$stage" "$scratch/noduos.dump"
cd "$release"
runuser -u postgres -- env PGDATABASE="$stage" NODUOS_MIGRATION_DIAGNOSTICS=1 /usr/bin/node scripts/migrate-runtime.mjs apply
runuser -u postgres -- psql --no-psqlrc --set=ON_ERROR_STOP=1 --dbname="$stage" <<'SQL'
BEGIN;
SELECT c.tenant_id AS tenant,c.id AS master,m.user_id AS actor FROM core.contexts c JOIN core.memberships m ON m.context_id=c.id AND m.tenant_id=c.tenant_id AND m.role IN ('owner','admin') WHERE c.kind='master' AND c.status='active' LIMIT 1 \gset master_
SELECT c.id AS partner,m.user_id AS actor FROM core.contexts c JOIN core.memberships m ON m.context_id=c.id AND m.tenant_id=c.tenant_id AND m.role IN ('owner','admin') WHERE c.kind='partner' AND c.status='active' AND c.parent_id=:'master_master' ORDER BY (c.name ILIKE '%2M%') DESC LIMIT 1 \gset partner_
SELECT c.id AS organization,m.user_id AS actor FROM core.contexts c JOIN core.memberships m ON m.context_id=c.id AND m.tenant_id=c.tenant_id AND m.role IN ('owner','admin') WHERE c.kind='organization' AND c.status='active' AND c.parent_id=:'partner_partner' LIMIT 1 \gset org_
SET LOCAL ROLE noduos_app;
SELECT set_config('app.tenant_id',:'master_tenant',true),set_config('app.context_id',:'partner_partner',true),set_config('app.user_id',:'partner_actor',true);
SELECT finance.save_connection('sandbox','{"iv":"example","tag":"example","data":"example"}'::jsonb,'abcd',repeat('a',64));
SELECT finance.save_webhook('wh_stage_partner','https://nodeos.example/api/v1/public/platform-finance/asaas/66b79ef0-56bc-4f97-ba3c-3e7f72eb1fdd');
SELECT finance.save_snapshot('{"balance":153.25}'::jsonb,NULL);
INSERT INTO finance.charges(id,tenant_id,context_id,request_hash,billing_type,amount,due_date,description,customer_name,customer_document,created_by,provider_id,status,target_context_id)
VALUES('00000000-0000-4000-8000-000000000010',:'master_tenant',:'partner_partner',repeat('a',64),'PIX',100,'2027-01-01','Teste isolado','Pessoa Exemplo','12345678901',:'partner_actor','pay_stage','PENDING',:'org_organization');
SELECT finance.accept_event(:'partner_partner','evt_stage','PAYMENT_RECEIVED','pay_stage','RECEIVED','2026-10-26T12:00:00Z') AS event_accepted;
DO $$ BEGIN IF (SELECT status FROM finance.charges WHERE provider_id='pay_stage')<>'RECEIVED' THEN RAISE EXCEPTION 'Payment event not applied'; END IF; END $$;
SELECT finance.accept_event(:'partner_partner','evt_stage','PAYMENT_RECEIVED','pay_stage','RECEIVED','2026-10-26T12:00:00Z') AS duplicate_ignored;
DO $$ BEGIN IF has_table_privilege('noduos_app','finance.accounts','SELECT') THEN RAISE EXCEPTION 'Raw accounts must be private'; END IF; IF (finance.connection()->>'webhookConfigured')<>'true' THEN RAISE EXCEPTION 'Webhook configuration missing'; END IF; END $$;
SELECT set_config('app.context_id',:'master_master',true),set_config('app.user_id',:'master_actor',true);
SELECT finance.save_connection('sandbox','{"iv":"other","tag":"other","data":"other"}'::jsonb,'efgh',repeat('b',64));
DO $$ BEGIN IF (SELECT count(*) FROM finance.charges)<>0 THEN RAISE EXCEPTION 'Partner charge leaked into master scope'; END IF; END $$;
DO $$ BEGIN IF has_table_privilege('noduos_app','finance.accounts','SELECT') THEN RAISE EXCEPTION 'Raw accounts must be private'; END IF; END $$;
SELECT finance.child_summary() AS partner_summary;
DO $$ BEGIN IF (finance.child_summary()::text NOT LIKE '%153.25%') THEN RAISE EXCEPTION 'Master summary missing partner snapshot'; END IF; END $$;
INSERT INTO finance.charges(id,tenant_id,context_id,request_hash,billing_type,amount,due_date,description,customer_name,customer_document,created_by,target_context_id)
VALUES('00000000-0000-4000-8000-000000000011',:'master_tenant',:'master_master',repeat('b',64),'PIX',120,'2027-01-01','Cobrança de parceiro','Parceiro Exemplo','12345678901',:'master_actor',:'partner_partner');
SELECT set_config('app.test_bad_target',:'org_organization',true);
DO $$ BEGIN
 BEGIN
  INSERT INTO finance.charges(id,tenant_id,context_id,request_hash,billing_type,amount,due_date,description,customer_name,customer_document,created_by,target_context_id)
  VALUES('00000000-0000-4000-8000-000000000013',current_setting('app.tenant_id')::uuid,current_setting('app.context_id')::uuid,repeat('d',64),'PIX',120,'2027-01-01','Destino fora do nível','Destino inválido','12345678901',current_setting('app.user_id')::uuid,current_setting('app.test_bad_target')::uuid);
  RAISE EXCEPTION 'Master billed organization directly';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
END $$;
SELECT set_config('app.context_id',:'org_organization',true),set_config('app.user_id',:'org_actor',true);
SELECT finance.save_connection('sandbox','{"iv":"org","tag":"org","data":"org"}'::jsonb,'ijkl',repeat('c',64));
INSERT INTO finance.charges(id,tenant_id,context_id,request_hash,billing_type,amount,due_date,description,customer_name,customer_document,created_by)
VALUES('00000000-0000-4000-8000-000000000012',:'master_tenant',:'org_organization',repeat('c',64),'PIX',80,'2027-01-01','Cobrança de locatário','Locatário Exemplo','12345678901',:'org_actor');
DO $$ BEGIN IF (SELECT count(*) FROM finance.charges)<>1 THEN RAISE EXCEPTION 'Organization financial scope leaked'; END IF; END $$;
SELECT set_config('app.context_id',:'partner_partner',true),set_config('app.user_id',:'partner_actor',true);
DO $$ BEGIN IF finance.child_summary()::text NOT LIKE '%"connected": true%' THEN RAISE EXCEPTION 'Partner summary missing organization'; END IF; END $$;
COMMIT;
SQL
echo 'PASS: migração 045, três contas independentes, cobrança por nível e isolamento dos resumos em banco temporário.'
