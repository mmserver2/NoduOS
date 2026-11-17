CREATE FUNCTION core.partner_manager_list(p_partner uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
DECLARE info jsonb;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind'<>'master' OR info->>'role' NOT IN ('owner','admin') OR NOT EXISTS
  (SELECT 1 FROM core.contexts c WHERE c.id=p_partner AND c.parent_id=(info->>'id')::uuid AND c.tenant_id=current_setting('app.tenant_id')::uuid AND c.kind='partner' AND c.status='active' AND c.deleted_at IS NULL)
 THEN RAISE EXCEPTION 'Partner scope denied' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
  'id',u.id,'name',u.name,'email',u.email,'role',m.role,
  'otherContexts',(SELECT count(*) FROM core.memberships a WHERE a.user_id=u.id AND a.status='active' AND a.context_id<>p_partner),
  'manageable',NOT EXISTS(SELECT 1 FROM core.memberships a JOIN core.contexts x ON x.id=a.context_id WHERE a.user_id=u.id AND a.status='active' AND a.context_id<>p_partner AND (x.parent_id=p_partner AND x.kind='organization' AND x.tenant_id=current_setting('app.tenant_id')::uuid) IS NOT TRUE)
 ) ORDER BY u.name,u.id) FROM core.memberships m JOIN core.users u ON u.id=m.user_id AND u.status='active' WHERE m.context_id=p_partner AND m.tenant_id=current_setting('app.tenant_id')::uuid AND m.status='active' AND m.role IN ('owner','admin')),'[]'::jsonb);
END $$;

CREATE FUNCTION core.partner_manager_update(p_partner uuid,p_user uuid,p_expected_email text,p_email text,p_password jsonb,p_shared_confirmed boolean,p_correlation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
DECLARE info jsonb; u core.users; others integer;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind'<>'master' OR info->>'role' NOT IN ('owner','admin') OR NOT EXISTS
  (SELECT 1 FROM core.contexts c WHERE c.id=p_partner AND c.parent_id=(info->>'id')::uuid AND c.tenant_id=current_setting('app.tenant_id')::uuid AND c.kind='partner' AND c.status='active' AND c.deleted_at IS NULL)
 THEN RAISE EXCEPTION 'Partner scope denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO u FROM core.users WHERE id=p_user AND status='active' FOR UPDATE;
 IF u.id IS NULL OR NOT EXISTS(SELECT 1 FROM core.memberships m WHERE m.user_id=p_user AND m.context_id=p_partner AND m.tenant_id=current_setting('app.tenant_id')::uuid AND m.status='active' AND m.role IN ('owner','admin')) THEN RAISE EXCEPTION 'Manager unavailable' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM core.memberships WHERE user_id=p_user AND status='active' FOR UPDATE;
 IF EXISTS(SELECT 1 FROM core.memberships a JOIN core.contexts x ON x.id=a.context_id WHERE a.user_id=p_user AND a.status='active' AND a.context_id<>p_partner AND (x.parent_id=p_partner AND x.kind='organization' AND x.tenant_id=current_setting('app.tenant_id')::uuid) IS NOT TRUE) THEN RAISE EXCEPTION 'Shared account outside partner' USING ERRCODE='42501'; END IF;
 SELECT count(*) INTO others FROM core.memberships WHERE user_id=p_user AND status='active' AND context_id<>p_partner;
 IF others>0 AND p_shared_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Shared account requires acknowledgement' USING ERRCODE='23514'; END IF;
 IF u.email IS DISTINCT FROM p_expected_email THEN RAISE EXCEPTION 'Manager changed' USING ERRCODE='40001'; END IF;
 IF p_email IS NULL OR p_email<>lower(p_email) OR length(p_email)>254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Invalid email' USING ERRCODE='23514'; END IF;
 IF p_password IS NOT NULL AND (length(p_password->>'salt')<>32 OR length(p_password->>'hash')<>128 OR jsonb_typeof(p_password->'params')<>'object') THEN RAISE EXCEPTION 'Invalid credential' USING ERRCODE='23514'; END IF;
 IF p_email<>u.email OR p_password IS NOT NULL THEN
  UPDATE core.users SET email=p_email,password_salt=coalesce(p_password->>'salt',password_salt),password_hash=coalesce(p_password->>'hash',password_hash),password_params=coalesce(p_password->'params',password_params),initial_password_required=CASE WHEN p_password IS NOT NULL THEN true ELSE initial_password_required END WHERE id=u.id;
  UPDATE core.user_sessions SET revoked_at=now() WHERE user_id=u.id AND revoked_at IS NULL;
  INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES(current_setting('app.tenant_id')::uuid,(info->>'id')::uuid,current_setting('app.user_id')::uuid,'partner.manager.credentials.updated','User',u.id::text,p_correlation,jsonb_build_object('partnerId',p_partner,'emailChanged',p_email<>u.email,'passwordReset',p_password IS NOT NULL,'otherContexts',others));
 END IF;
END $$;
ALTER FUNCTION core.partner_manager_list(uuid) OWNER TO noduos_owner;
ALTER FUNCTION core.partner_manager_update(uuid,uuid,text,text,jsonb,boolean,uuid) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.partner_manager_list(uuid),core.partner_manager_update(uuid,uuid,text,text,jsonb,boolean,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.partner_manager_list(uuid),core.partner_manager_update(uuid,uuid,text,text,jsonb,boolean,uuid) TO noduos_app;
