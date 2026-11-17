CREATE OR REPLACE FUNCTION core.master_operations()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog, core, ops
AS $function$
DECLARE context_info jsonb; master_tenant uuid;
BEGIN
  context_info := core.current_context_info();
  IF context_info->>'kind' <> 'master' OR context_info->>'role' NOT IN ('owner','admin') THEN
    RAISE EXCEPTION 'Master operations denied' USING ERRCODE='42501';
  END IF;
  master_tenant := (context_info->>'tenantId')::uuid;
  RETURN jsonb_build_object(
    'devices', jsonb_build_object(
      'total', (SELECT count(*) FROM ops.devices WHERE tenant_id=master_tenant),
      'online', (SELECT count(*) FROM ops.devices WHERE tenant_id=master_tenant AND status='online'),
      'offline', (SELECT count(*) FROM ops.devices WHERE tenant_id=master_tenant AND status='offline'),
      'other', (SELECT count(*) FROM ops.devices WHERE tenant_id=master_tenant AND status NOT IN ('online','offline'))
    ),
    'tunnels', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',t.id,'name',t.name,'context',c.name,'configuredStatus',t.status,
      'peerPublicKey',t.peer_public_key,'lastRecordedHandshake',t.last_handshake_at
    ) ORDER BY c.name,t.name) FROM ops.network_tunnels t
    JOIN core.contexts c ON c.id=t.context_id AND c.tenant_id=t.tenant_id
    WHERE t.tenant_id=master_tenant), '[]'::jsonb),
    'attention', COALESCE((SELECT jsonb_agg(item ORDER BY (item->>'offline')::int DESC)
      FROM (SELECT jsonb_build_object('context',c.name,'total',count(d.id),
        'offline',count(d.id) FILTER (WHERE d.status='offline')) AS item
      FROM core.contexts c JOIN ops.devices d ON d.context_id=c.id AND d.tenant_id=c.tenant_id
      WHERE c.tenant_id=master_tenant GROUP BY c.id,c.name
      HAVING count(d.id) FILTER (WHERE d.status='offline')>0
      ORDER BY count(d.id) FILTER (WHERE d.status='offline') DESC LIMIT 8) x), '[]'::jsonb)
  );
END $function$;
REVOKE ALL ON FUNCTION core.master_operations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.master_operations() TO noduos_app;
