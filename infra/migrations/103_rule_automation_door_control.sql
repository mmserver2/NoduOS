ALTER TABLE community.video_rule_automation_runs
  ADD COLUMN controller_device_id uuid,
  ADD COLUMN output_number integer,
  ADD COLUMN attempt_count smallint NOT NULL DEFAULT 0;

ALTER TABLE community.video_rule_automation_runs
  DROP CONSTRAINT video_rule_automation_runs_state_check;

ALTER TABLE community.video_rule_automation_runs
  ADD CONSTRAINT video_rule_automation_runs_state_check
  CHECK (state IN ('notified','test_match','accepted','rejected','unknown','failed'));

ALTER TABLE community.video_rule_automation_runs
  ADD CONSTRAINT video_rule_automation_runs_attempt_count_check
  CHECK (attempt_count >= 0 AND attempt_count <= 2);

ALTER TABLE community.video_rule_automation_runs
  ADD CONSTRAINT video_rule_automation_runs_controller_fkey
  FOREIGN KEY (tenant_id,context_id,controller_device_id) REFERENCES ops.devices(tenant_id,context_id,id);

COMMENT ON COLUMN community.video_rule_automation_runs.controller_device_id IS
  'Set only when action_type=door-control: the controller that was (or would be) commanded.';
COMMENT ON COLUMN community.video_rule_automation_runs.output_number IS
  'Set only when action_type=door-control: the physical output commanded.';
