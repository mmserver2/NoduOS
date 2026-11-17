-- A camera belongs to an access point, not to a person. New points stay disabled.
ALTER TABLE community.access_points
 ADD COLUMN camera_device_id uuid,
 ADD COLUMN door_number integer NOT NULL DEFAULT 1 CHECK (door_number BETWEEN 1 AND 32),
 ADD COLUMN opening_enabled boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT access_point_camera_scope_fk FOREIGN KEY (tenant_id,context_id,camera_device_id)
  REFERENCES ops.devices(tenant_id,context_id,id);

CREATE TABLE community.remote_open_attempts (
 id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 user_id uuid NOT NULL,
 person_id uuid NOT NULL,
 access_point_id uuid NOT NULL,
 idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 160),
 state text NOT NULL CHECK (state IN ('pending','accepted','rejected','unknown')),
 created_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 correlation_id uuid NOT NULL,
 UNIQUE (tenant_id,context_id,user_id,idempotency_key),
 FOREIGN KEY (tenant_id,context_id,access_point_id)
  REFERENCES community.access_points(tenant_id,context_id,id)
);
CREATE INDEX remote_open_point_recent_idx
 ON community.remote_open_attempts(tenant_id,context_id,access_point_id,created_at DESC);
ALTER TABLE community.remote_open_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE community.remote_open_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON community.remote_open_attempts
 USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT UPDATE(camera_device_id,device_id,door_number,opening_enabled,status) ON community.access_points TO noduos_app;
GRANT SELECT,INSERT,UPDATE(state,completed_at) ON community.remote_open_attempts TO noduos_app;
