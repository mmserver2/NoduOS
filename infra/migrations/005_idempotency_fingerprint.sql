BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
ALTER TABLE core.idempotency_keys
  ADD COLUMN IF NOT EXISTS request_fingerprint text
  CONSTRAINT idempotency_request_fingerprint_format
  CHECK (request_fingerprint IS NULL OR request_fingerprint ~ '^[a-f0-9]{64}$');
COMMENT ON COLUMN core.idempotency_keys.request_fingerprint IS
  'SHA-256 of versioned canonical command, including tenant, context, actor and validated input. NULL historical records cannot be replayed by the new runtime.';
COMMIT;
