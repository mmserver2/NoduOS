ALTER TABLE ops.video_lpr_events ADD COLUMN IF NOT EXISTS evidence_expires_at timestamptz;
CREATE INDEX IF NOT EXISTS video_lpr_evidence_expiry ON ops.video_lpr_events(evidence_expires_at) WHERE evidence_jpeg IS NOT NULL;
CREATE INDEX IF NOT EXISTS video_intelligence_evidence_expiry ON ops.video_intelligence_incidents(evidence_expires_at) WHERE evidence_jpeg IS NOT NULL;
