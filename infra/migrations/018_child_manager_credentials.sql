BEGIN;
CREATE FUNCTION core.child_manager(p_child uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
DECLARE info jsonb; result jsonb; total integer;
BEGIN
 info:=core.current_context_info();
 IF NOT (info->>'canProvision')::boolean OR NOT EXISTS(SELECT 1 FROM core.contexts WHERE id=p_child AND parent_id=(info->>'id')::uuid AND tenant_id=(info->>'tenantId')::uuid AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT count(*),jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'name',u.name))->0 INTO total,result FROM core.memberships m JOIN core.users u ON u.id=m.user_id AND u.status='active' WHERE m.context_id=p_child AND m.status='active' AND m.role='owner' AND NOT EXISTS(SELECT 1 FROM core.memberships other WHERE other.user_id=u.id AND other.context_id<>p_child AND other.status='active');
 IF total<>1 THEN RETURN NULL; END IF; RETURN result;
END $$;
ALTER FUNCTION core.context_children() RENAME TO context_children_base_018;
CREATE FUNCTION core.context_children() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
DECLARE result jsonb; children jsonb;
BEGIN result:=core.context_children_base_018();SELECT coalesce(jsonb_agg(x||jsonb_build_object('manager',core.child_manager((x->>'id')::uuid))),'[]'::jsonb) INTO children FROM jsonb_array_elements(result->'items') x;RETURN jsonb_set(result,'{items}',children);END $$;
CREATE FUNCTION core.update_child_manager(p_child uuid,p_expected_email text,p_email text,p_password jsonb,p_correlation uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
DECLARE manager jsonb; u core.users; info jsonb;
BEGIN
 info:=core.current_context_info();
 PERFORM 1 FROM core.contexts WHERE id=p_child FOR UPDATE;
 manager:=core.child_manager(p_child);
 IF manager IS NULL THEN RAISE EXCEPTION 'Manager not uniquely scoped' USING ERRCODE='42501'; END IF;
 SELECT * INTO u FROM core.users WHERE id=(manager->>'id')::uuid FOR UPDATE;
 IF u.email IS DISTINCT FROM p_expected_email THEN RAISE EXCEPTION 'Manager changed' USING ERRCODE='40001'; END IF;
 IF p_email IS NULL OR p_email<>lower(p_email) OR length(p_email)>254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Invalid email' USING ERRCODE='23514'; END IF;
 IF p_password IS NOT NULL AND (length(p_password->>'salt')<>32 OR length(p_password->>'hash')<>128 OR jsonb_typeof(p_password->'params')<>'object') THEN RAISE EXCEPTION 'Invalid credential' USING ERRCODE='23514'; END IF;
 UPDATE core.users SET email=p_email,password_salt=coalesce(p_password->>'salt',password_salt),password_hash=coalesce(p_password->>'hash',password_hash),password_params=coalesce(p_password->'params',password_params),initial_password_required=CASE WHEN p_password IS NOT NULL THEN true ELSE initial_password_required END WHERE id=u.id;
 IF p_email<>u.email OR p_password IS NOT NULL THEN
 UPDATE core.user_sessions SET revoked_at=now() WHERE user_id=u.id AND revoked_at IS NULL;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES((info->>'tenantId')::uuid,(info->>'id')::uuid,current_setting('app.user_id')::uuid,'manager.credentials.updated','User',u.id::text,p_correlation,jsonb_build_object('emailChanged',p_email<>u.email,'passwordReset',p_password IS NOT NULL));
 END IF;
END $$;
ALTER FUNCTION core.child_manager(uuid) OWNER TO noduos_owner;
ALTER FUNCTION core.context_children() OWNER TO noduos_owner;
ALTER FUNCTION core.update_child_manager(uuid,text,text,jsonb,uuid) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.child_manager(uuid),core.context_children(),core.update_child_manager(uuid,text,text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.child_manager(uuid),core.context_children(),core.update_child_manager(uuid,text,text,jsonb,uuid) TO noduos_app;
COMMIT;
