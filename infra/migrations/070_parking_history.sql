CREATE TABLE IF NOT EXISTS ops.parking_observations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL,
  context_id uuid NOT NULL,
  condominium_id uuid NOT NULL,
  rule_id uuid NOT NULL REFERENCES ops.video_intelligence_rules(id) ON DELETE CASCADE,
  device_id uuid NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT now(),
  state text NOT NULL CHECK (state IN ('free','occupied','unknown')),
  revision timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS parking_observations_history_idx ON ops.parking_observations (tenant_id,context_id,condominium_id,rule_id,observed_at DESC);
ALTER TABLE ops.parking_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.parking_observations FORCE ROW LEVEL SECURITY;
CREATE POLICY parking_observations_scope ON ops.parking_observations
 USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,DELETE ON ops.parking_observations TO noduos_app;
GRANT USAGE,SELECT ON SEQUENCE ops.parking_observations_id_seq TO noduos_app;
