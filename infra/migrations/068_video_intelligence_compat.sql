-- Compatibility migration for installations that received the console before
-- the optional LPR region/settings columns. Additive and safe to re-run.
ALTER TABLE ops.video_lpr_selection ADD COLUMN IF NOT EXISTS region jsonb;
ALTER TABLE ops.video_lpr_selection ADD COLUMN IF NOT EXISTS settings jsonb;
