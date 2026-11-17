CREATE TABLE community.registered_vehicles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 condominium_id uuid NOT NULL, location_id uuid NOT NULL, person_id uuid NOT NULL,
 plate text NOT NULL CHECK(plate ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'), label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 80),
 enabled boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,context_id,id), UNIQUE(tenant_id,context_id,condominium_id,plate),
 FOREIGN KEY(tenant_id,context_id,location_id) REFERENCES community.locations(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,person_id) REFERENCES ops.people(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id),
 FOREIGN KEY(tenant_id,context_id,condominium_id) REFERENCES ops.condominiums(tenant_id,context_id,id)
);
ALTER TABLE community.registered_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE community.registered_vehicles FORCE ROW LEVEL SECURITY;
CREATE POLICY registered_vehicles_scope ON community.registered_vehicles USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,UPDATE,DELETE ON community.registered_vehicles TO noduos_app;
CREATE TABLE community.video_access_automations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, context_id uuid NOT NULL, condominium_id uuid NOT NULL,
 access_point_id uuid NOT NULL, camera_device_id uuid NOT NULL, name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 min_confidence real NOT NULL DEFAULT 0.92 CHECK(min_confidence BETWEEN 0.5 AND 1), status text NOT NULL DEFAULT 'test' CHECK(status IN ('test','active','paused')),
 cooldown_seconds integer NOT NULL DEFAULT 60 CHECK(cooldown_seconds BETWEEN 10 AND 86400), created_by uuid NOT NULL REFERENCES core.users(id), activated_by uuid REFERENCES core.users(id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,access_point_id) REFERENCES community.access_points(tenant_id,context_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,context_id,camera_device_id) REFERENCES ops.devices(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,condominium_id) REFERENCES ops.condominiums(tenant_id,context_id,id)
);
ALTER TABLE community.video_access_automations ENABLE ROW LEVEL SECURITY;
ALTER TABLE community.video_access_automations FORCE ROW LEVEL SECURITY;
CREATE POLICY video_access_automations_scope ON community.video_access_automations USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,UPDATE,DELETE ON community.video_access_automations TO noduos_app;
CREATE TABLE community.video_access_automation_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, context_id uuid NOT NULL, automation_id uuid NOT NULL,
 lpr_event_id uuid NOT NULL, plate text NOT NULL, confidence real NOT NULL, vehicle_id uuid, state text NOT NULL CHECK(state IN ('test_match','unmatched','low_confidence','authorized','accepted','rejected','unknown','failed')),
 controller_device_id uuid, output_number integer, initiator_user_id uuid REFERENCES core.users(id), observed_at timestamptz NOT NULL,
 attempt_count smallint NOT NULL DEFAULT 0 CHECK(attempt_count BETWEEN 0 AND 2), detail text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,context_id,automation_id,lpr_event_id),
 FOREIGN KEY(tenant_id,context_id,automation_id) REFERENCES community.video_access_automations(tenant_id,context_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,context_id,vehicle_id) REFERENCES community.registered_vehicles(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,controller_device_id) REFERENCES ops.devices(tenant_id,context_id,id)
);
CREATE INDEX video_access_runs_recent ON community.video_access_automation_runs(tenant_id,context_id,automation_id,created_at DESC);
ALTER TABLE community.video_access_automation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE community.video_access_automation_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY video_access_automation_runs_scope ON community.video_access_automation_runs USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,UPDATE ON community.video_access_automation_runs TO noduos_app;
CREATE INDEX registered_vehicles_lookup ON community.registered_vehicles(tenant_id,context_id,condominium_id,plate) WHERE enabled;
CREATE INDEX video_access_automation_camera ON community.video_access_automations(tenant_id,context_id,camera_device_id,status);
