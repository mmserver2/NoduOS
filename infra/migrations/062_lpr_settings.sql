-- Existing cameras retain the historic LPR behavior until explicitly changed.
ALTER TABLE ops.video_lpr_selection ADD COLUMN IF NOT EXISTS settings jsonb;
