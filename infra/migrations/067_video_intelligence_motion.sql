-- Add generic, privacy-preserving motion zones to the Video Intelligence catalog.
ALTER TABLE ops.video_intelligence_rules DROP CONSTRAINT IF EXISTS video_intelligence_rules_type_check;
ALTER TABLE ops.video_intelligence_rules
  ADD CONSTRAINT video_intelligence_rules_type_check
  CHECK (type IN ('person_zone','vehicle_zone','motion_zone','line_crossing','loitering','camera_health'));

ALTER TABLE ops.video_intelligence_incidents DROP CONSTRAINT IF EXISTS video_intelligence_incidents_kind_check;
ALTER TABLE ops.video_intelligence_incidents
  ADD CONSTRAINT video_intelligence_incidents_kind_check
  CHECK (kind IN ('person_zone','vehicle_zone','motion_zone','line_crossing','loitering','camera_health'));
