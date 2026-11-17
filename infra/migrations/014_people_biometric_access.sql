\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE noduos_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
ALTER TABLE ops.people ADD COLUMN IF NOT EXISTS contact text;
ALTER TABLE ops.people ADD COLUMN IF NOT EXISTS cpf text;
ALTER TABLE ops.people ADD COLUMN IF NOT EXISTS photo_ref text;
ALTER TABLE ops.people ADD COLUMN IF NOT EXISTS external_reference text;
CREATE UNIQUE INDEX IF NOT EXISTS people_external_reference_scope_idx ON ops.people(tenant_id,context_id,external_reference) WHERE external_reference IS NOT NULL;
CREATE TABLE IF NOT EXISTS ops.person_device_access (
 id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL REFERENCES core.tenants(id),
 context_id uuid NOT NULL,
 person_id uuid NOT NULL REFERENCES ops.people(id) ON DELETE CASCADE,
 device_id uuid NOT NULL REFERENCES ops.devices(id) ON DELETE CASCADE,
 external_person_id text NOT NULL,
 sync_status text NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending','synced','failed','removed')),
 sync_message text,
 synced_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,context_id,person_id,device_id),
 UNIQUE(tenant_id,context_id,device_id,external_person_id),
 FOREIGN KEY (tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS person_device_access_scope_idx ON ops.person_device_access(tenant_id,context_id,person_id);
ALTER TABLE ops.person_device_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.person_device_access FORCE ROW LEVEL SECURITY;
CREATE POLICY person_device_access_isolation ON ops.person_device_access USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,UPDATE,DELETE ON ops.person_device_access TO noduos_app;
COMMIT;
