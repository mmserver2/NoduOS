BEGIN;
ALTER TABLE ops.devices ADD COLUMN IF NOT EXISTS device_model text;
ALTER TABLE ops.devices ADD COLUMN IF NOT EXISTS profile_id text;
ALTER TABLE ops.devices ADD COLUMN IF NOT EXISTS integration_state jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE ops.devices ADD CONSTRAINT devices_model_length CHECK (device_model IS NULL OR char_length(device_model) BETWEEN 1 AND 120);
ALTER TABLE ops.devices ADD CONSTRAINT devices_profile_length CHECK (profile_id IS NULL OR char_length(profile_id) BETWEEN 1 AND 120);
COMMIT;
