\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE noduos_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

ALTER TABLE core.contexts ADD COLUMN brand_secondary_color text CHECK (brand_secondary_color IS NULL OR brand_secondary_color ~ '^#[0-9a-fA-F]{6}$');
ALTER TABLE core.contexts ADD COLUMN brand_logo_url text CHECK (brand_logo_url IS NULL OR (char_length(brand_logo_url) BETWEEN 12 AND 2048 AND brand_logo_url ~ '^https://[^[:space:]]+$'));

CREATE OR REPLACE FUNCTION core.effective_brand() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; ctx core.contexts; leaf core.contexts; legacy ops.settings; brand_name text; primary_color text; secondary_color text; logo_url text; name_source text; primary_source text; secondary_source text; logo_source text;
BEGIN
 info:=core.current_context_info();
 SELECT * INTO ctx FROM core.contexts WHERE id=(info->>'id')::uuid;
 leaf:=ctx;
 LOOP
  IF brand_name IS NULL AND ctx.brand_name IS NOT NULL THEN brand_name:=ctx.brand_name;name_source:=ctx.name;END IF;
  IF primary_color IS NULL AND ctx.brand_color IS NOT NULL THEN primary_color:=ctx.brand_color;primary_source:=ctx.name;END IF;
  IF secondary_color IS NULL AND ctx.brand_secondary_color IS NOT NULL THEN secondary_color:=ctx.brand_secondary_color;secondary_source:=ctx.name;END IF;
  IF logo_url IS NULL AND ctx.brand_logo_url IS NOT NULL THEN logo_url:=ctx.brand_logo_url;logo_source:=ctx.name;END IF;
  IF ctx.parent_id IS NULL THEN
   SELECT * INTO legacy FROM ops.settings WHERE tenant_id=ctx.tenant_id AND context_id=ctx.id;
   IF brand_name IS NULL AND legacy.organization_name IS NOT NULL THEN brand_name:=legacy.organization_name;name_source:=ctx.name;END IF;
   IF primary_color IS NULL AND legacy.primary_color IS NOT NULL THEN primary_color:=legacy.primary_color;primary_source:=ctx.name;END IF;
   EXIT;
  END IF;
  SELECT * INTO ctx FROM core.contexts WHERE id=ctx.parent_id AND tenant_id=leaf.tenant_id;
 END LOOP;
 RETURN jsonb_build_object('organization_name',coalesce(brand_name,leaf.name),'primary_color',coalesce(primary_color,'#00A37A'),'secondary_color',coalesce(secondary_color,'#2563EB'),'logo_url',logo_url,'version',leaf.brand_version,
 'sources',jsonb_build_object('name',coalesce(name_source,leaf.name),'primary',coalesce(primary_source,'NodeOS'),'secondary',coalesce(secondary_source,'NodeOS'),'logo',logo_source),
 'overrides',jsonb_build_object('organizationName',leaf.brand_name,'primaryColor',leaf.brand_color,'secondaryColor',leaf.brand_secondary_color,'logoUrl',leaf.brand_logo_url),'hasParent',leaf.parent_id IS NOT NULL);
END $$;

CREATE FUNCTION core.save_context_brand(p_name text,p_primary text,p_secondary text,p_logo text,p_version bigint,p_correlation uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; ctx core.contexts;
BEGIN
 info:=core.current_context_info();
 IF info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Brand write denied' USING ERRCODE='42501';END IF;
 SELECT * INTO ctx FROM core.contexts WHERE id=(info->>'id')::uuid FOR UPDATE;
 IF ctx.brand_version<>p_version OR p_version IS NULL THEN RAISE EXCEPTION 'Brand version conflict' USING ERRCODE='40001';END IF;
 UPDATE core.contexts SET brand_name=p_name,brand_color=p_primary,brand_secondary_color=p_secondary,brand_logo_url=p_logo,brand_version=brand_version+1 WHERE id=ctx.id;
 IF ctx.parent_id IS NULL THEN
  INSERT INTO ops.settings(tenant_id,context_id,organization_name,primary_color) VALUES(ctx.tenant_id,ctx.id,coalesce(p_name,ctx.name),coalesce(p_primary,'#00A37A'))
  ON CONFLICT(tenant_id,context_id) DO UPDATE SET organization_name=excluded.organization_name,primary_color=excluded.primary_color,updated_at=now();
 END IF;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES(ctx.tenant_id,ctx.id,current_setting('app.user_id')::uuid,'brand.updated','Context',ctx.id::text,p_correlation,jsonb_build_object('version',ctx.brand_version+1,'inheritsPrimary',p_primary IS NULL,'inheritsSecondary',p_secondary IS NULL,'inheritsLogo',p_logo IS NULL,'hasLogo',p_logo IS NOT NULL));
 RETURN core.effective_brand();
END $$;

CREATE FUNCTION core.provision_child_with_manager(p_id uuid,p_name text,p_type text,p_primary text,p_secondary text,p_logo text,p_modules text[],p_manager_name text,p_manager_email text,p_manager_salt text,p_manager_hash text,p_manager_params jsonb,p_correlation uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE result jsonb; parent_info jsonb; parent_context_id uuid; parent_tenant_id uuid; manager_id uuid:=gen_random_uuid();
BEGIN
 parent_info:=core.current_context_info(); parent_context_id:=(parent_info->>'id')::uuid;
 IF p_manager_name IS NULL OR char_length(btrim(p_manager_name)) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Manager name invalid' USING ERRCODE='23514';END IF;
 IF p_manager_email IS NULL OR p_manager_email<>lower(p_manager_email) OR p_manager_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR char_length(p_manager_email)>254 THEN RAISE EXCEPTION 'Manager email invalid' USING ERRCODE='23514';END IF;
 IF p_primary IS NOT NULL AND p_primary !~ '^#[0-9a-fA-F]{6}$' OR p_secondary IS NOT NULL AND p_secondary !~ '^#[0-9a-fA-F]{6}$' OR p_logo IS NOT NULL AND (char_length(p_logo) NOT BETWEEN 12 AND 2048 OR p_logo !~ '^https://[^[:space:]]+$') THEN RAISE EXCEPTION 'Brand invalid' USING ERRCODE='23514';END IF;
 IF p_manager_salt IS NULL OR char_length(p_manager_salt)<>32 OR p_manager_hash IS NULL OR char_length(p_manager_hash)<>128 OR p_manager_params IS NULL OR jsonb_typeof(p_manager_params)<>'object' THEN RAISE EXCEPTION 'Manager password credential invalid' USING ERRCODE='23514';END IF;
 SELECT c.tenant_id INTO parent_tenant_id FROM core.contexts c WHERE c.id=parent_context_id;
 IF EXISTS(SELECT 1 FROM core.users WHERE email=p_manager_email) THEN RAISE EXCEPTION 'Manager email already exists' USING ERRCODE='23505';END IF;
 result:=core.provision_child(p_id,p_name,p_type,p_primary,p_modules,p_correlation);
 UPDATE core.contexts SET brand_secondary_color=p_secondary,brand_logo_url=p_logo WHERE id=p_id;
 INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params,initial_password_required) VALUES(manager_id,p_manager_email,btrim(p_manager_name),p_manager_salt,p_manager_hash,p_manager_params,true);
 INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES(gen_random_uuid(),manager_id,parent_tenant_id,p_id,'owner');
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES(parent_tenant_id,parent_context_id,current_setting('app.user_id')::uuid,'context.manager.account.issued','Context',p_id::text,p_correlation,jsonb_build_object('managerAccountCreated',true));
 RETURN result || jsonb_build_object('manager',jsonb_build_object('email',p_manager_email,'initialPasswordRequired',true));
END $$;

REVOKE ALL ON FUNCTION core.save_context_brand(text,text,text,text,bigint,uuid),core.provision_child_with_manager(uuid,text,text,text,text,text,text[],text,text,text,text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.effective_brand(),core.save_context_brand(text,text,text,text,bigint,uuid),core.provision_child_with_manager(uuid,text,text,text,text,text,text[],text,text,text,text,jsonb,uuid) TO noduos_app;
COMMIT;
