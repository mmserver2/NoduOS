BEGIN;
CREATE OR REPLACE FUNCTION core.update_self_account(p_token text,p_expected_hash text,p_name text,p_email text,p_salt text,p_hash text,p_params jsonb,p_correlation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=core,pg_temp AS $$
DECLARE s record; u core.users%ROWTYPE; sensitive boolean;
BEGIN
 SELECT * INTO s FROM core.get_session(p_token,'access');
 IF s.user_id IS NULL THEN RAISE EXCEPTION 'ACCOUNT_SESSION_INVALID' USING ERRCODE='42501'; END IF;
 SELECT * INTO u FROM core.users WHERE id=s.user_id FOR UPDATE;
 IF u.password_hash<>p_expected_hash THEN RAISE EXCEPTION 'ACCOUNT_CHANGED' USING ERRCODE='40001'; END IF;
 IF length(btrim(p_name)) NOT BETWEEN 2 AND 120 OR length(p_email)>254 OR p_email<>lower(p_email) OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'ACCOUNT_INVALID' USING ERRCODE='22023'; END IF;
 IF (p_hash IS NULL)<>(p_salt IS NULL) OR (p_hash IS NULL)<>(p_params IS NULL) THEN RAISE EXCEPTION 'ACCOUNT_INVALID' USING ERRCODE='22023'; END IF;
 sensitive := p_email<>u.email OR p_hash IS NOT NULL;
 UPDATE core.users SET name=btrim(p_name),email=p_email,password_salt=coalesce(p_salt,password_salt),password_hash=coalesce(p_hash,password_hash),password_params=coalesce(p_params,password_params) WHERE id=u.id;
 IF sensitive THEN UPDATE core.user_sessions SET revoked_at=now() WHERE user_id=u.id AND revoked_at IS NULL; END IF;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES(s.tenant_id,s.context_id,u.id,'account.self.updated','User',u.id,p_correlation,jsonb_build_object('nameChanged',p_name<>u.name,'emailChanged',p_email<>u.email,'passwordChanged',p_hash IS NOT NULL,'sessionsRevoked',sensitive));
 RETURN jsonb_build_object('name',btrim(p_name),'email',p_email,'reauthenticate',sensitive);
END $$;
ALTER FUNCTION core.update_self_account(text,text,text,text,text,text,jsonb,uuid) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.update_self_account(text,text,text,text,text,text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.update_self_account(text,text,text,text,text,text,jsonb,uuid) TO noduos_app;
COMMIT;
