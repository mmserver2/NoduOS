ALTER TABLE community.video_access_automations
  ADD COLUMN profile_kinds text[] NOT NULL DEFAULT ARRAY['resident']::text[];

ALTER TABLE community.video_access_automations
  ADD CONSTRAINT video_access_automation_profiles_valid
  CHECK (
    cardinality(profile_kinds) > 0
    AND profile_kinds <@ ARRAY['resident','visitor','provider']::text[]
  );

COMMENT ON COLUMN community.video_access_automations.profile_kinds IS
  'Allowed person profiles for a LPR-triggered access automation. Existing automations default to residents only.';
