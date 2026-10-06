\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE noduos_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

ALTER TABLE core.users ADD COLUMN initial_password_required boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION core.current_context_info() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,core AS $$
DECLARE ctx core.contexts; actor_role text; ancestor core.contexts; depth integer:=0; requires_initial_password boolean;
BEGIN
 SELECT c.* INTO ctx FROM core.contexts c JOIN core.tenants t ON t.id=c.tenant_id AND t.status='active'
 WHERE c.id::text=current_setting('app.context_id',true) AND c.tenant_id::text=current_setting('app.tenant_id',true) AND c.status='active';
 SELECT m.role,u.initial_password_required INTO actor_role,requires_initial_password FROM core.memberships m JOIN core.users u ON u.id=m.user_id AND u.status='active'
 WHERE m.tenant_id=ctx.tenant_id AND m.context_id=ctx.id AND m.user_id::text=current_setting('app.user_id',true) AND m.status='active';
 IF ctx.id IS NULL OR actor_role IS NULL THEN RAISE EXCEPTION 'Context denied' USING ERRCODE='42501';END IF;
 ancestor:=ctx;
 WHILE ancestor.parent_id IS NOT NULL LOOP
  depth:=depth+1;
  IF depth>2 THEN RAISE EXCEPTION 'Invalid hierarchy' USING ERRCODE='42501';END IF;
  SELECT * INTO ancestor FROM core.contexts WHERE id=ancestor.parent_id AND tenant_id=ctx.tenant_id AND status='active';
  IF ancestor.id IS NULL THEN RAISE EXCEPTION 'Ancestor inactive' USING ERRCODE='42501';END IF;
 END LOOP;
 RETURN jsonb_build_object('id',ctx.id,'tenantId',ctx.tenant_id,'name',ctx.name,'kind',ctx.kind,'parentId',ctx.parent_id,'organizationType',ctx.organization_type,'role',actor_role,'canProvision',actor_role IN ('owner','admin') AND ctx.kind IN ('master','partner'),'initialPasswordRequired',requires_initial_password);
END $$;

CREATE FUNCTION core.provision_child_with_manager(p_id uuid,p_name text,p_type text,p_color text,p_modules text[],p_manager_name text,p_manager_email text,p_manager_salt text,p_manager_hash text,p_manager_params jsonb,p_correlation uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE result jsonb; parent_info jsonb; parent_context_id uuid; parent_tenant_id uuid; manager_id uuid:=gen_random_uuid();
BEGIN
 parent_info:=core.current_context_info();
 parent_context_id:=(parent_info->>'id')::uuid;
 IF p_manager_name IS NULL OR char_length(btrim(p_manager_name)) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Manager name invalid' USING ERRCODE='23514';END IF;
 IF p_manager_email IS NULL OR p_manager_email<>lower(p_manager_email) OR p_manager_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR char_length(p_manager_email)>254 THEN RAISE EXCEPTION 'Manager email invalid' USING ERRCODE='23514';END IF;
 IF p_manager_salt IS NULL OR char_length(p_manager_salt)<>32 OR p_manager_hash IS NULL OR char_length(p_manager_hash)<>128 OR p_manager_params IS NULL OR jsonb_typeof(p_manager_params)<>'object' THEN RAISE EXCEPTION 'Manager password credential invalid' USING ERRCODE='23514';END IF;
 SELECT c.tenant_id INTO parent_tenant_id FROM core.contexts c WHERE c.id=parent_context_id;
 IF EXISTS(SELECT 1 FROM core.users WHERE email=p_manager_email) THEN RAISE EXCEPTION 'Manager email already exists' USING ERRCODE='23505';END IF;
 result:=core.provision_child(p_id,p_name,p_type,p_color,p_modules,p_correlation);
 INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params,initial_password_required) VALUES(manager_id,p_manager_email,btrim(p_manager_name),p_manager_salt,p_manager_hash,p_manager_params,true);
 INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES(gen_random_uuid(),manager_id,parent_tenant_id,p_id,'owner');
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES(parent_tenant_id,parent_context_id,current_setting('app.user_id')::uuid,'context.manager.account.issued','Context',p_id::text,p_correlation,jsonb_build_object('managerAccountCreated',true));
 RETURN result || jsonb_build_object('manager',jsonb_build_object('email',p_manager_email,'initialPasswordRequired',true));
END $$;

CREATE FUNCTION core.complete_initial_password(p_session uuid,p_salt text,p_hash text,p_params jsonb,p_correlation uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
DECLARE info jsonb; actor_user_id uuid:=current_setting('app.user_id')::uuid;
BEGIN
 info:=core.current_context_info();
 IF NOT coalesce((info->>'initialPasswordRequired')::boolean,false) THEN RAISE EXCEPTION 'Initial password is not required' USING ERRCODE='23514';END IF;
 IF p_salt IS NULL OR char_length(p_salt)<>32 OR p_hash IS NULL OR char_length(p_hash)<>128 OR p_params IS NULL OR jsonb_typeof(p_params)<>'object' THEN RAISE EXCEPTION 'Password credential invalid' USING ERRCODE='23514';END IF;
 IF NOT EXISTS(SELECT 1 FROM core.user_sessions s WHERE s.id=p_session AND s.user_id=actor_user_id AND s.revoked_at IS NULL) THEN RAISE EXCEPTION 'Session denied' USING ERRCODE='42501';END IF;
 UPDATE core.users SET password_salt=p_salt,password_hash=p_hash,password_params=p_params,initial_password_required=false WHERE id=actor_user_id;
 UPDATE core.user_sessions SET revoked_at=now() WHERE user_id=actor_user_id AND id<>p_session AND revoked_at IS NULL;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES((info->>'tenantId')::uuid,(info->>'id')::uuid,actor_user_id,'auth.initial_password.completed','User',actor_user_id::text,p_correlation,jsonb_build_object('otherSessionsRevoked',true));
END $$;

REVOKE ALL ON FUNCTION core.provision_child_with_manager(uuid,text,text,text,text[],text,text,text,text,jsonb,uuid),core.complete_initial_password(uuid,text,text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.provision_child_with_manager(uuid,text,text,text,text[],text,text,text,text,jsonb,uuid),core.complete_initial_password(uuid,text,text,jsonb,uuid) TO noduos_app;
COMMIT;
