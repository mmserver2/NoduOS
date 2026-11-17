-- A manager may reset only a portal account exclusive to this person and context.
CREATE FUNCTION core.reset_person_portal_password(p_person uuid,p_salt text,p_hash text,p_params jsonb,p_correlation uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; account_id uuid; linked_count integer; membership_count integer;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind'<>'organization' OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 IF length(p_salt)<>32 OR length(p_hash)<>128 OR jsonb_typeof(p_params)<>'object' THEN RAISE EXCEPTION 'Invalid credential' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM ops.people p WHERE p.id=p_person AND p.tenant_id::text=current_setting('app.tenant_id') AND p.context_id::text=current_setting('app.context_id') AND p.status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Person unavailable' USING ERRCODE='P0002'; END IF;
 SELECT l.user_id INTO account_id FROM ops.person_account_links l WHERE l.person_id=p_person AND l.tenant_id::text=current_setting('app.tenant_id') AND l.context_id::text=current_setting('app.context_id');
 IF account_id IS NULL THEN RAISE EXCEPTION 'Portal account unavailable' USING ERRCODE='P0002'; END IF;
 PERFORM 1 FROM core.users u WHERE u.id=account_id AND u.status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Portal account unavailable' USING ERRCODE='P0002'; END IF;
 SELECT count(*) INTO linked_count FROM ops.person_account_links WHERE user_id=account_id;
 SELECT count(*) INTO membership_count FROM core.memberships WHERE user_id=account_id;
 IF linked_count<>1 OR membership_count<>1 OR NOT EXISTS (
  SELECT 1 FROM core.memberships m WHERE m.user_id=account_id AND m.tenant_id::text=current_setting('app.tenant_id') AND m.context_id::text=current_setting('app.context_id') AND m.role='end_user' AND m.status='active'
 ) THEN RAISE EXCEPTION 'Shared account cannot be reset by this manager' USING ERRCODE='23514'; END IF;
 UPDATE core.users SET password_salt=p_salt,password_hash=p_hash,password_params=p_params,password_change_suggested=true WHERE id=account_id;
 UPDATE core.user_sessions SET revoked_at=now() WHERE user_id=account_id AND revoked_at IS NULL;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES(current_setting('app.tenant_id')::uuid,current_setting('app.context_id')::uuid,current_setting('app.user_id')::uuid,'person.password.reset','Person',p_person::text,p_correlation,jsonb_build_object('sessionsRevoked',true));
END $$;
REVOKE ALL ON FUNCTION core.reset_person_portal_password(uuid,text,text,jsonb,uuid) FROM PUBLIC,noduos_app;
GRANT EXECUTE ON FUNCTION core.reset_person_portal_password(uuid,text,text,jsonb,uuid) TO noduos_app;
