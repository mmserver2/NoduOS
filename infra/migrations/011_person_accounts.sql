\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE noduos_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

ALTER TABLE ops.people ADD COLUMN user_id uuid UNIQUE REFERENCES core.users(id);
CREATE INDEX people_user_scope_idx ON ops.people(tenant_id,context_id,user_id) WHERE user_id IS NOT NULL;

CREATE FUNCTION core.provision_person_account(p_person_id uuid,p_name text,p_email text,p_salt text,p_hash text,p_params jsonb,p_correlation uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; actor_role text; actor_id uuid; tenant_id uuid; context_id uuid; account_id uuid:=gen_random_uuid();
BEGIN
 info:=core.current_context_info();actor_role:=info->>'role';actor_id:=current_setting('app.user_id')::uuid;tenant_id:=(info->>'tenantId')::uuid;context_id:=(info->>'id')::uuid;
 IF info->>'kind'<>'organization' OR actor_role NOT IN ('owner','admin','operator') THEN RAISE EXCEPTION 'Person account provisioning denied' USING ERRCODE='42501';END IF;
 IF p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Person name invalid' USING ERRCODE='23514';END IF;
 IF p_email IS NULL OR p_email<>lower(p_email) OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR char_length(p_email)>254 THEN RAISE EXCEPTION 'Person email invalid' USING ERRCODE='23514';END IF;
 IF p_salt IS NULL OR char_length(p_salt)<>32 OR p_hash IS NULL OR char_length(p_hash)<>128 OR p_params IS NULL OR jsonb_typeof(p_params)<>'object' THEN RAISE EXCEPTION 'Person password credential invalid' USING ERRCODE='23514';END IF;
 IF EXISTS(SELECT 1 FROM core.users WHERE email=p_email) THEN RAISE EXCEPTION 'Person email already exists' USING ERRCODE='23505';END IF;
 INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params,initial_password_required) VALUES(account_id,p_email,btrim(p_name),p_salt,p_hash,p_params,true);
 INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES(gen_random_uuid(),account_id,tenant_id,context_id,'viewer');
 INSERT INTO ops.people(id,tenant_id,context_id,user_id,name,email,status) VALUES(p_person_id,tenant_id,context_id,account_id,btrim(p_name),p_email,'active');
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES(tenant_id,context_id,actor_id,'person.account.issued','Person',p_person_id::text,p_correlation,jsonb_build_object('viewerAccountCreated',true));
 RETURN jsonb_build_object('id',p_person_id,'name',btrim(p_name),'email',p_email,'status','active','accountIssued',true,'initialPasswordRequired',true);
END $$;

REVOKE ALL ON FUNCTION core.provision_person_account(uuid,text,text,text,text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.provision_person_account(uuid,text,text,text,text,jsonb,uuid) TO noduos_app;
COMMIT;
