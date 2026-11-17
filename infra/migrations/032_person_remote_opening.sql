-- A remote opening is an explicit person-to-point grant. Existing effective
-- role grants are carried forward; new people default to no remote opening.
CREATE TABLE community.person_opening_permissions (
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 person_id uuid NOT NULL,
 access_point_id uuid NOT NULL,
 enabled boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,context_id,person_id,access_point_id),
 FOREIGN KEY (tenant_id,context_id,person_id)
  REFERENCES ops.people(tenant_id,context_id,id) ON DELETE CASCADE,
 FOREIGN KEY (tenant_id,context_id,access_point_id)
  REFERENCES community.access_points(tenant_id,context_id,id) ON DELETE CASCADE
);
ALTER TABLE community.person_opening_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE community.person_opening_permissions FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON community.person_opening_permissions
 USING (tenant_id::text=current_setting('app.tenant_id',true)
  AND context_id::text=current_setting('app.context_id',true))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true)
  AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,UPDATE(enabled,updated_at) ON community.person_opening_permissions TO noduos_app;

INSERT INTO community.person_opening_permissions(tenant_id,context_id,person_id,access_point_id,enabled)
SELECT DISTINCT a.tenant_id,a.context_id,a.person_id,p.access_point_id,true
FROM community.assignments a
JOIN ops.people person ON person.id=a.person_id AND person.tenant_id=a.tenant_id AND person.context_id=a.context_id
JOIN community.policies p ON p.tenant_id=a.tenant_id AND p.context_id=a.context_id AND p.role_id=a.role_id
JOIN community.access_points point ON point.id=p.access_point_id AND point.tenant_id=p.tenant_id AND point.context_id=p.context_id
WHERE person.status='active' AND a.status='active' AND a.valid_from<=now()
 AND (a.valid_until IS NULL OR a.valid_until>now())
 AND p.status='active' AND p.action='remote_open' AND p.effect='allow'
 AND (p.binding_location_id IS NULL OR p.binding_location_id=a.location_id)
 AND (p.valid_from IS NULL OR p.valid_from<=now())
 AND (p.valid_until IS NULL OR p.valid_until>now())
 AND point.status='active' AND point.opening_enabled=true
 AND NOT EXISTS (
  SELECT 1 FROM community.policies deny
  WHERE deny.tenant_id=p.tenant_id AND deny.context_id=p.context_id
   AND deny.access_point_id=p.access_point_id AND deny.role_id=a.role_id
   AND deny.action='remote_open' AND deny.effect='deny' AND deny.status='active'
   AND (deny.binding_location_id IS NULL OR deny.binding_location_id=a.location_id)
   AND (deny.valid_from IS NULL OR deny.valid_from<=now())
   AND (deny.valid_until IS NULL OR deny.valid_until>now())
 );
