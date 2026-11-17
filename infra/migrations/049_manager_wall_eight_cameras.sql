-- The manager videowall is intentionally capped at eight simultaneous tiles.
-- Existing six-slot configurations remain valid; the two new positions start empty.
ALTER TABLE ops.manager_camera_slots
  DROP CONSTRAINT IF EXISTS manager_camera_slots_slot_check;

ALTER TABLE ops.manager_camera_slots
  ADD CONSTRAINT manager_camera_slots_slot_check
  CHECK (slot BETWEEN 1 AND 8);
