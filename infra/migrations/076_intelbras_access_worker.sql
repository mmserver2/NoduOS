CREATE FUNCTION core.intelbras_access_worker_scopes()
RETURNS TABLE(tenant_id uuid,context_id uuid,user_id uuid)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog,core,ops AS $$
 SELECT DISTINCT ON (d.tenant_id,d.context_id) d.tenant_id,d.context_id,m.user_id
 FROM ops.devices d
 JOIN ops.condominiums co ON co.id=d.condominium_id AND co.tenant_id=d.tenant_id AND co.context_id=d.context_id AND co.status='active'
 JOIN core.tenants t ON t.id=d.tenant_id AND t.status='active'
 JOIN core.contexts ctx ON ctx.id=d.context_id AND ctx.tenant_id=d.tenant_id AND ctx.status='active'
 JOIN core.memberships m ON m.tenant_id=d.tenant_id AND m.context_id=d.context_id AND m.status='active' AND m.role IN ('owner','admin')
 JOIN core.users u ON u.id=m.user_id AND u.status='active'
 WHERE d.kind='facial' AND d.integration_protocol='intelbras-biot-cgi'
 ORDER BY d.tenant_id,d.context_id,(m.role='owner') DESC,m.user_id
$$;
ALTER FUNCTION core.intelbras_access_worker_scopes() OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.intelbras_access_worker_scopes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.intelbras_access_worker_scopes() TO noduos_app;
