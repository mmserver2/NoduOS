BEGIN;
ALTER TABLE ops.person_device_access ADD COLUMN IF NOT EXISTS desired_enabled boolean NOT NULL DEFAULT true;
UPDATE ops.person_device_access SET desired_enabled=false WHERE sync_status='removed';
COMMIT;
