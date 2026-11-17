
-- An endpoint is a global PBX identity and cannot belong to two contexts.
-- State becomes active only through a separate, verified PBX provisioning
-- process; saving the management form alone cannot activate an entry.
CREATE TABLE voip.entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
 kind text NOT NULL CHECK (kind IN ('sip_intercom','ip_doorphone','face_terminal','virtual')),
 endpoint text NOT NULL UNIQUE CHECK (endpoint ~ '^nv-[a-z0-9-]{1,40}$'),
 location_id uuid REFERENCES ops.spaces(id),
 camera_id uuid REFERENCES ops.devices(id),
 controller_id uuid REFERENCES ops.devices(id),
 enabled boolean NOT NULL DEFAULT false,
 provisioning_state text NOT NULL DEFAULT 'pending' CHECK (provisioning_state IN ('pending','provisioning','active','failed','suspended')),
 version integer NOT NULL DEFAULT 1 CHECK (version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
ALTER TABLE voip.entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE voip.entries FORCE ROW LEVEL SECURITY;
CREATE POLICY voip_entry_read ON voip.entries FOR SELECT
 USING (tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND core.current_context_info()->>'role' IN ('owner','admin')
   AND EXISTS (SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip'));
CREATE POLICY voip_entry_insert ON voip.entries FOR INSERT
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND core.current_context_info()->>'role' IN ('owner','admin')
   AND provisioning_state='pending' AND enabled=false
   AND EXISTS (SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip')
   AND (location_id IS NULL OR EXISTS (SELECT 1 FROM ops.spaces s WHERE s.id=entries.location_id AND s.tenant_id=entries.tenant_id AND s.context_id=entries.context_id AND s.status='active'))
   AND (camera_id IS NULL OR EXISTS (SELECT 1 FROM ops.devices d WHERE d.id=entries.camera_id AND d.tenant_id=entries.tenant_id AND d.context_id=entries.context_id))
   AND (controller_id IS NULL OR EXISTS (SELECT 1 FROM ops.devices d WHERE d.id=entries.controller_id AND d.tenant_id=entries.tenant_id AND d.context_id=entries.context_id)));
CREATE POLICY voip_entry_update ON voip.entries FOR UPDATE
 USING (tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND core.current_context_info()->>'role' IN ('owner','admin')
   AND EXISTS (SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip'))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND core.current_context_info()->>'role' IN ('owner','admin')
   AND EXISTS (SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip')
   AND (location_id IS NULL OR EXISTS (SELECT 1 FROM ops.spaces s WHERE s.id=entries.location_id AND s.tenant_id=entries.tenant_id AND s.context_id=entries.context_id AND s.status='active'))
   AND (camera_id IS NULL OR EXISTS (SELECT 1 FROM ops.devices d WHERE d.id=entries.camera_id AND d.tenant_id=entries.tenant_id AND d.context_id=entries.context_id))
   AND (controller_id IS NULL OR EXISTS (SELECT 1 FROM ops.devices d WHERE d.id=entries.controller_id AND d.tenant_id=entries.tenant_id AND d.context_id=entries.context_id)));
REVOKE ALL ON voip.entries FROM PUBLIC,noduos_app;
GRANT SELECT ON voip.entries TO noduos_app;
GRANT INSERT(id,tenant_id,context_id,name,kind,endpoint,location_id,camera_id,controller_id) ON voip.entries TO noduos_app;
GRANT UPDATE(name,kind,location_id,camera_id,controller_id,version,updated_at) ON voip.entries TO noduos_app;
