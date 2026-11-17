
-- Configuration is distinct from the existing PBX requests: adding this
-- foundation cannot redirect or interrupt calls already in service.
CREATE TABLE IF NOT EXISTS voip.unit_call_policies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 unit_id uuid NOT NULL REFERENCES ops.spaces(id),
 dial_code text NOT NULL CHECK (dial_code ~ '^[0-9]{1,6}$'),
 enabled boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1 CHECK (version > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (tenant_id,context_id) REFERENCES core.contexts(tenant_id,id),
 UNIQUE (tenant_id,context_id,unit_id),
 UNIQUE (tenant_id,context_id,dial_code)
);

CREATE TABLE IF NOT EXISTS voip.unit_call_destinations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 policy_id uuid NOT NULL REFERENCES voip.unit_call_policies(id) ON DELETE CASCADE,
 person_id uuid NOT NULL REFERENCES ops.people(id),
 priority integer NOT NULL CHECK (priority BETWEEN 1 AND 100),
 portal_enabled boolean NOT NULL DEFAULT true,
 contingency_number text CHECK (contingency_number IS NULL OR contingency_number ~ '^[0-9]{10,11}$'),
 enabled boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (policy_id,person_id),
 UNIQUE (policy_id,priority)
);

-- Default-deny until the API and its tenant-scoped policies are deployed and
-- tested together.  In particular, foreign keys by ID alone do not establish
-- that a space or person belongs to the policy's tenant and context.
ALTER TABLE voip.unit_call_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE voip.unit_call_policies FORCE ROW LEVEL SECURITY;
ALTER TABLE voip.unit_call_destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE voip.unit_call_destinations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON voip.unit_call_policies,voip.unit_call_destinations FROM PUBLIC;
CREATE POLICY unit_call_policy_read ON voip.unit_call_policies FOR SELECT
 USING (tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND core.current_context_info()->>'role' IN ('owner','admin')
   AND EXISTS (SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip'));
CREATE POLICY unit_call_policy_insert ON voip.unit_call_policies FOR INSERT
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND core.current_context_info()->>'role' IN ('owner','admin')
   AND EXISTS (SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip')
   AND EXISTS (SELECT 1 FROM ops.spaces s WHERE s.id=unit_call_policies.unit_id AND s.tenant_id=unit_call_policies.tenant_id AND s.context_id=unit_call_policies.context_id AND s.status='active'));
CREATE POLICY unit_call_policy_update ON voip.unit_call_policies FOR UPDATE
 USING (tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND core.current_context_info()->>'role' IN ('owner','admin')
   AND EXISTS (SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip'))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND core.current_context_info()->>'role' IN ('owner','admin')
   AND EXISTS (SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip')
   AND EXISTS (SELECT 1 FROM ops.spaces s WHERE s.id=unit_call_policies.unit_id AND s.tenant_id=unit_call_policies.tenant_id AND s.context_id=unit_call_policies.context_id AND s.status='active'));
CREATE POLICY unit_call_destination_read ON voip.unit_call_destinations FOR SELECT
 USING (EXISTS (SELECT 1 FROM voip.unit_call_policies p WHERE p.id=policy_id));
CREATE POLICY unit_call_destination_insert ON voip.unit_call_destinations FOR INSERT
 WITH CHECK (EXISTS (SELECT 1 FROM voip.unit_call_policies policy JOIN ops.people person
   ON person.id=person_id AND person.tenant_id=policy.tenant_id AND person.context_id=policy.context_id
   AND person.unit_id=policy.unit_id AND person.status='active' WHERE policy.id=policy_id));
CREATE POLICY unit_call_destination_update ON voip.unit_call_destinations FOR UPDATE
 USING (EXISTS (SELECT 1 FROM voip.unit_call_policies p WHERE p.id=policy_id))
 WITH CHECK (EXISTS (SELECT 1 FROM voip.unit_call_policies policy JOIN ops.people person
   ON person.id=person_id AND person.tenant_id=policy.tenant_id AND person.context_id=policy.context_id
   AND person.unit_id=policy.unit_id AND person.status='active' WHERE policy.id=policy_id));
CREATE POLICY unit_call_destination_delete ON voip.unit_call_destinations FOR DELETE
 USING (EXISTS (SELECT 1 FROM voip.unit_call_policies p WHERE p.id=policy_id));
GRANT SELECT,INSERT,UPDATE ON voip.unit_call_policies TO noduos_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON voip.unit_call_destinations TO noduos_app;
