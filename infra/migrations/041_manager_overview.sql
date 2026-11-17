-- Scoped operational data for the manager's camera wall, facial readers and
-- manually requested door pulses. A manager pulse is not a resident pulse.
CREATE TABLE IF NOT EXISTS ops.manager_camera_slots (
 tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 6),
 device_id uuid NOT NULL,
 PRIMARY KEY (tenant_id,context_id,slot),
 UNIQUE (tenant_id,context_id,device_id),
 FOREIGN KEY (tenant_id,context_id,device_id) REFERENCES ops.devices(tenant_id,context_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS ops.facial_access_events (
 tenant_id uuid NOT NULL, context_id uuid NOT NULL, device_id uuid NOT NULL,
 event_key text NOT NULL, occurred_at timestamptz NOT NULL,
 person_name text, employee_no text, major integer, minor integer,
 captured_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,context_id,device_id,event_key),
 FOREIGN KEY (tenant_id,context_id,device_id) REFERENCES ops.devices(tenant_id,context_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS facial_access_recent_idx ON ops.facial_access_events(tenant_id,context_id,occurred_at DESC);
CREATE TABLE IF NOT EXISTS community.manager_open_attempts (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 user_id uuid NOT NULL, access_point_id uuid NOT NULL,
 idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 160),
 state text NOT NULL CHECK (state IN ('pending','accepted','rejected','unknown')),
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
 correlation_id uuid NOT NULL,
 UNIQUE (tenant_id,context_id,user_id,idempotency_key),
 FOREIGN KEY (tenant_id,context_id,access_point_id) REFERENCES community.access_points(tenant_id,context_id,id)
);
CREATE INDEX IF NOT EXISTS manager_open_point_recent_idx ON community.manager_open_attempts(tenant_id,context_id,access_point_id,created_at DESC);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['ops.manager_camera_slots','ops.facial_access_events','community.manager_open_attempts'] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY scope ON %s USING (tenant_id::text=current_setting(''app.tenant_id'',true) AND context_id::text=current_setting(''app.context_id'',true)) WITH CHECK (tenant_id::text=current_setting(''app.tenant_id'',true) AND context_id::text=current_setting(''app.context_id'',true))',t);
 END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE,DELETE ON ops.manager_camera_slots TO noduos_app;
GRANT SELECT,INSERT ON ops.facial_access_events TO noduos_app;
GRANT SELECT,INSERT,UPDATE(state,completed_at) ON community.manager_open_attempts TO noduos_app;
