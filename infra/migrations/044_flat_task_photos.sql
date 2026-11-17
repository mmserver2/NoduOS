-- Existing tasks retain their current completion contract. New tasks require
-- four authenticated evidence images before completion and final verification.
ALTER TABLE flat.tasks ADD COLUMN photo_required boolean NOT NULL DEFAULT false;
ALTER TABLE flat.tasks ALTER COLUMN photo_required SET DEFAULT true;
ALTER TABLE flat.tasks ADD COLUMN review_note text;
ALTER TABLE flat.tasks ADD CONSTRAINT flat_tasks_scope_identity UNIQUE(tenant_id,context_id,id);

CREATE TABLE flat.task_photos(
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 task_id uuid NOT NULL,
 slot smallint NOT NULL CHECK(slot BETWEEN 1 AND 4),
 data bytea NOT NULL CHECK(octet_length(data) BETWEEN 100 AND 700000),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 uploaded_by uuid NOT NULL REFERENCES core.users(id),
 uploaded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(task_id,slot),
 UNIQUE(task_id,fingerprint),
 FOREIGN KEY(tenant_id,context_id,task_id)
  REFERENCES flat.tasks(tenant_id,context_id,id) ON DELETE CASCADE
);
CREATE INDEX flat_task_photos_scope ON flat.task_photos(tenant_id,context_id,task_id);
ALTER TABLE flat.task_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY flat_task_photo_read ON flat.task_photos FOR SELECT USING(
 tenant_id::text=current_setting('app.tenant_id',true)
 AND context_id::text=current_setting('app.context_id',true)
 AND EXISTS(SELECT 1 FROM flat.tasks t WHERE t.id=task_id)
);
CREATE POLICY flat_task_photo_write ON flat.task_photos FOR ALL USING(
 tenant_id::text=current_setting('app.tenant_id',true)
 AND context_id::text=current_setting('app.context_id',true)
 AND EXISTS(SELECT 1 FROM flat.tasks t WHERE t.id=task_id AND t.status='in_progress')
) WITH CHECK(
 tenant_id::text=current_setting('app.tenant_id',true)
 AND context_id::text=current_setting('app.context_id',true)
 AND EXISTS(SELECT 1 FROM flat.tasks t WHERE t.id=task_id AND t.status='in_progress')
);
GRANT SELECT,INSERT,UPDATE ON flat.task_photos TO noduos_app;
