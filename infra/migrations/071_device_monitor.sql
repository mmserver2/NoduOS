CREATE TABLE IF NOT EXISTS ops.device_monitor_state (
 device_id uuid PRIMARY KEY REFERENCES ops.devices(id) ON DELETE CASCADE,
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 checked_at timestamptz,
 failures integer NOT NULL DEFAULT 0 CHECK (failures BETWEEN 0 AND 10),
 result text NOT NULL DEFAULT 'unknown' CHECK (result IN ('reachable','no_response','unknown'))
);
ALTER TABLE ops.device_monitor_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.device_monitor_state FORCE ROW LEVEL SECURITY;
CREATE POLICY device_monitor_scope ON ops.device_monitor_state
 USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT ON ops.device_monitor_state TO noduos_app;
