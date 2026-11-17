CREATE TABLE ops.local_camera_agents (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  context_id uuid NOT NULL,
  condominium_id uuid NOT NULL REFERENCES ops.condominiums(id),
  created_by uuid NOT NULL REFERENCES core.users(id),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 100),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  FOREIGN KEY (tenant_id, context_id) REFERENCES core.contexts(tenant_id,id)
);
ALTER TABLE ops.local_camera_agents OWNER TO noduos_owner;
ALTER TABLE ops.local_camera_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.local_camera_agents FORCE ROW LEVEL SECURITY;
CREATE POLICY local_camera_agents_scope ON ops.local_camera_agents
 USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,UPDATE ON ops.local_camera_agents TO noduos_app;
CREATE FUNCTION core.get_local_camera_agent(p_hash text)
RETURNS TABLE(agent_id uuid,tenant_id uuid,context_id uuid,condominium_id uuid,user_id uuid)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog,core,ops AS $$
 SELECT a.id,a.tenant_id,a.context_id,a.condominium_id,a.created_by
 FROM ops.local_camera_agents a
 JOIN core.memberships m ON m.tenant_id=a.tenant_id AND m.context_id=a.context_id AND m.user_id=a.created_by AND m.status='active' AND m.role IN ('owner','admin')
 JOIN core.users u ON u.id=a.created_by AND u.status='active'
 JOIN core.tenants t ON t.id=a.tenant_id AND t.status='active'
 JOIN core.contexts c ON c.id=a.context_id AND c.tenant_id=a.tenant_id AND c.status='active'
 JOIN ops.condominiums co ON co.id=a.condominium_id AND co.tenant_id=a.tenant_id AND co.context_id=a.context_id AND co.status='active'
 WHERE a.token_hash=p_hash AND a.revoked_at IS NULL LIMIT 1
$$;
ALTER FUNCTION core.get_local_camera_agent(text) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.get_local_camera_agent(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.get_local_camera_agent(text) TO noduos_app;
