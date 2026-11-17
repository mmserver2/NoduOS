-- Additive and backwards compatible: NULL means analyze the entire frame.
ALTER TABLE ops.video_lpr_selection ADD COLUMN IF NOT EXISTS region jsonb;
