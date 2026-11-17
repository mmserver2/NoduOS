-- Preserve an intentionally empty position instead of silently restoring a
-- default camera when the manager clears the wall.
ALTER TABLE ops.manager_camera_slots ALTER COLUMN device_id DROP NOT NULL;
