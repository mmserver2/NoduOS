ALTER TABLE community.video_access_automations
  ADD COLUMN trigger_type text NOT NULL DEFAULT 'lpr',
  ADD COLUMN action_type text NOT NULL DEFAULT 'door-control';

ALTER TABLE community.video_access_automations
  ADD CONSTRAINT video_access_automations_trigger_type_check
  CHECK (trigger_type = ANY (ARRAY['lpr','person_zone','vehicle_zone','motion_zone','loitering','camera_health']::text[]));

ALTER TABLE community.video_access_automations
  ADD CONSTRAINT video_access_automations_action_type_check
  CHECK (action_type = ANY (ARRAY['door-control','notify']::text[]));

ALTER TABLE community.video_access_automations ALTER COLUMN access_point_id DROP NOT NULL;

ALTER TABLE community.video_access_automations
  ADD CONSTRAINT video_access_automations_action_shape_check
  CHECK (
    (action_type = 'door-control' AND access_point_id IS NOT NULL)
    OR (action_type = 'notify' AND access_point_id IS NULL)
  );

COMMENT ON COLUMN community.video_access_automations.trigger_type IS
  'What fires this automation: lpr (plate match, existing behavior) or one of the video_intelligence_rules kinds. Existing rows default to lpr.';
COMMENT ON COLUMN community.video_access_automations.action_type IS
  'What the automation does when it fires. door-control (existing behavior, needs access_point_id) or notify (in-app notification, no access point).';

CREATE TABLE community.video_rule_automation_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, context_id uuid NOT NULL, automation_id uuid NOT NULL,
 incident_id uuid NOT NULL, rule_id uuid, kind text NOT NULL, confidence real,
 state text NOT NULL CHECK(state IN ('notified','failed')), detail text, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,context_id,automation_id,incident_id),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id),
 FOREIGN KEY(tenant_id,context_id,automation_id) REFERENCES community.video_access_automations(tenant_id,context_id,id) ON DELETE CASCADE,
 FOREIGN KEY(rule_id) REFERENCES ops.video_intelligence_rules(id) ON DELETE SET NULL,
 FOREIGN KEY(incident_id) REFERENCES ops.video_intelligence_incidents(id)
);
CREATE INDEX video_rule_automation_runs_recent ON community.video_rule_automation_runs(tenant_id,context_id,automation_id,created_at DESC);
ALTER TABLE community.video_rule_automation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE community.video_rule_automation_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY video_rule_automation_runs_scope ON community.video_rule_automation_runs USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT ON community.video_rule_automation_runs TO noduos_app;
