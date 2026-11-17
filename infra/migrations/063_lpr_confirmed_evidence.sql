-- A single bounded JPEG is retained only for a confirmed LPR event.
-- Candidate frames and OCR fragments are never persisted.
ALTER TABLE ops.video_lpr_events
 ADD COLUMN IF NOT EXISTS evidence_jpeg bytea,
 ADD COLUMN IF NOT EXISTS evidence_sha256 text;
ALTER TABLE ops.video_lpr_events
 ADD CONSTRAINT video_lpr_evidence_size CHECK(evidence_jpeg IS NULL OR octet_length(evidence_jpeg) BETWEEN 100 AND 500000),
 ADD CONSTRAINT video_lpr_evidence_hash CHECK((evidence_jpeg IS NULL AND evidence_sha256 IS NULL) OR (evidence_jpeg IS NOT NULL AND evidence_sha256 ~ '^[0-9a-f]{64}$'));
