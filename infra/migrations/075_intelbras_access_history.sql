CREATE TABLE ops.intelbras_access_events (
 tenant_id uuid NOT NULL,context_id uuid NOT NULL,device_id uuid NOT NULL,event_key text NOT NULL,
 occurred_at timestamptz NOT NULL,person_name text,employee_no text,
 access_method integer,access_result text,access_door integer,access_direction text,
 captured_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,context_id,device_id,event_key),
 FOREIGN KEY(tenant_id,context_id,device_id) REFERENCES ops.devices(tenant_id,context_id,id) ON DELETE CASCADE
);
CREATE INDEX intelbras_access_events_recent_idx ON ops.intelbras_access_events(tenant_id,context_id,occurred_at DESC);
ALTER TABLE ops.intelbras_access_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.intelbras_access_events FORCE ROW LEVEL SECURITY;
CREATE POLICY intelbras_access_events_scope ON ops.intelbras_access_events USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT ON ops.intelbras_access_events TO noduos_app;
CREATE TABLE ops.intelbras_access_cursors (
 tenant_id uuid NOT NULL,context_id uuid NOT NULL,device_id uuid NOT NULL,
 next_offset integer NOT NULL DEFAULT 0 CHECK (next_offset>=0), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,context_id,device_id),
 FOREIGN KEY(tenant_id,context_id,device_id) REFERENCES ops.devices(tenant_id,context_id,id) ON DELETE CASCADE
);
ALTER TABLE ops.intelbras_access_cursors ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.intelbras_access_cursors FORCE ROW LEVEL SECURITY;
CREATE POLICY intelbras_access_cursors_scope ON ops.intelbras_access_cursors USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,UPDATE ON ops.intelbras_access_cursors TO noduos_app;
CREATE VIEW ops.manager_access_events WITH (security_invoker=true) AS
 SELECT tenant_id,context_id,device_id,event_key,occurred_at,person_name,employee_no,major,minor,'hikvision'::text AS source,NULL::integer AS access_method,NULL::text AS access_result,NULL::integer AS access_door,NULL::text AS access_direction FROM ops.facial_access_events WHERE minor IN (75,76,77,78)
 UNION ALL
 SELECT tenant_id,context_id,device_id,event_key,occurred_at,person_name,employee_no,NULL::integer AS major,NULL::integer AS minor,'intelbras'::text AS source,access_method,access_result,access_door,access_direction FROM ops.intelbras_access_events;
GRANT SELECT ON ops.manager_access_events TO noduos_app;
