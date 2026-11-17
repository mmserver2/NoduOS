CREATE TABLE ops.video_intelligence_rules (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  context_id uuid NOT NULL,
  condominium_id uuid NOT NULL REFERENCES ops.condominiums(id),
  device_id uuid NOT NULL REFERENCES ops.devices(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('person_zone','vehicle_zone','line_crossing','loitering','camera_health')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  enabled boolean NOT NULL DEFAULT true,
  severity text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  cooldown_seconds integer NOT NULL CHECK (cooldown_seconds BETWEEN 5 AND 86400),
  schedule jsonb NOT NULL DEFAULT '{}'::jsonb,
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE INDEX video_intelligence_rules_scope_device ON ops.video_intelligence_rules(tenant_id,context_id,condominium_id,device_id) WHERE enabled;
ALTER TABLE ops.video_intelligence_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.video_intelligence_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY video_intelligence_rules_scope ON ops.video_intelligence_rules
 USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,UPDATE,DELETE ON ops.video_intelligence_rules TO noduos_app;

CREATE TABLE ops.video_intelligence_incidents (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  context_id uuid NOT NULL,
  condominium_id uuid NOT NULL REFERENCES ops.condominiums(id),
  rule_id uuid REFERENCES ops.video_intelligence_rules(id) ON DELETE SET NULL,
  device_id uuid REFERENCES ops.devices(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('person_zone','vehicle_zone','line_crossing','loitering','camera_health')),
  subject_type text CHECK (subject_type IN ('person','vehicle','camera')),
  confidence real CHECK (confidence IS NULL OR (confidence>=0 AND confidence<=1)),
  observed_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','acknowledged','resolved')),
  acknowledged_at timestamptz,
  acknowledged_by uuid REFERENCES core.users(id),
  resolved_at timestamptz,
  resolved_by uuid REFERENCES core.users(id),
  note text CHECK (note IS NULL OR length(note)<=1000),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  evidence_jpeg bytea,
  evidence_sha256 text,
  evidence_expires_at timestamptz,
  FOREIGN KEY (tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE INDEX video_intelligence_incidents_scope_time ON ops.video_intelligence_incidents(tenant_id,context_id,condominium_id,observed_at DESC);
CREATE INDEX video_intelligence_incidents_queue ON ops.video_intelligence_incidents(tenant_id,context_id,condominium_id,status,observed_at DESC);
ALTER TABLE ops.video_intelligence_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.video_intelligence_incidents FORCE ROW LEVEL SECURITY;
CREATE POLICY video_intelligence_incidents_scope ON ops.video_intelligence_incidents
 USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,UPDATE,DELETE ON ops.video_intelligence_incidents TO noduos_app;
