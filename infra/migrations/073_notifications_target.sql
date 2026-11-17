ALTER TABLE ops.notifications ADD COLUMN condominium_id uuid;
CREATE INDEX notifications_created_global ON ops.notifications(created_at DESC);
