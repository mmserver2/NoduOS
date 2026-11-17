ALTER TABLE core.contexts DROP CONSTRAINT contexts_organization_type_check;
ALTER TABLE core.contexts ADD CONSTRAINT contexts_organization_type_check
 CHECK(organization_type IN ('condominium','coworking','school','business','hospitality_flat'));
ALTER TABLE core.memberships DROP CONSTRAINT memberships_role_check;
ALTER TABLE core.memberships ADD CONSTRAINT memberships_role_check
 CHECK(role IN ('owner','admin','operator','viewer','end_user','unit_manager'));

CREATE SCHEMA IF NOT EXISTS flat AUTHORIZATION noduos_owner;
CREATE TABLE flat.units(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 code text NOT NULL CHECK(char_length(code) BETWEEN 1 AND 40),
 name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 120),
 floor text, status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
 created_by uuid NOT NULL REFERENCES core.users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(context_id,code), UNIQUE(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE TABLE flat.unit_managers(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL, unit_id uuid NOT NULL,
 user_id uuid NOT NULL REFERENCES core.users(id), status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
 created_by uuid NOT NULL REFERENCES core.users(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(context_id,unit_id,user_id), FOREIGN KEY(tenant_id,context_id,unit_id) REFERENCES flat.units(tenant_id,context_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE TABLE flat.stays(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL, unit_id uuid NOT NULL,
 guest_name text NOT NULL CHECK(char_length(guest_name) BETWEEN 2 AND 120), document text, contact text,
 source text NOT NULL CHECK(source IN ('airbnb','booking','direct','other')), booking_reference text,
 check_in timestamptz NOT NULL, check_out timestamptz NOT NULL CHECK(check_out>check_in),
 guest_count integer NOT NULL DEFAULT 1 CHECK(guest_count BETWEEN 1 AND 30),
 status text NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','checked_in','checked_out','cancelled')),
 portaria_status text NOT NULL DEFAULT 'pending' CHECK(portaria_status IN ('pending','acknowledged','cancelled')),
 notes text, created_by uuid NOT NULL REFERENCES core.users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,context_id,id), FOREIGN KEY(tenant_id,context_id,unit_id) REFERENCES flat.units(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE INDEX flat_units_scope ON flat.units(tenant_id,context_id,status,code);
CREATE INDEX flat_managers_user ON flat.unit_managers(tenant_id,context_id,user_id,status);
CREATE INDEX flat_stays_arrival ON flat.stays(tenant_id,context_id,check_in,status);

DO $policies$ DECLARE target regclass; BEGIN
 FOREACH target IN ARRAY ARRAY['flat.units'::regclass,'flat.unit_managers'::regclass,'flat.stays'::regclass] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',target);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',target);
  EXECUTE format('CREATE POLICY scope ON %s USING(tenant_id::text=current_setting(''app.tenant_id'',true) AND context_id::text=current_setting(''app.context_id'',true)) WITH CHECK(tenant_id::text=current_setting(''app.tenant_id'',true) AND context_id::text=current_setting(''app.context_id'',true))',target);
 END LOOP;
END $policies$;
REVOKE ALL ON SCHEMA flat FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA flat FROM PUBLIC;
GRANT USAGE ON SCHEMA flat TO noduos_app;
GRANT SELECT,INSERT,UPDATE ON flat.units,flat.unit_managers,flat.stays TO noduos_app;

-- Makes the new category available to existing commercial roots without changing organizations.
ALTER TABLE core.module_entitlements NO FORCE ROW LEVEL SECURITY;
INSERT INTO core.module_entitlements(tenant_id,context_id,module_id,enabled)
SELECT e.tenant_id,e.context_id,'condo.hospitality',true FROM core.module_entitlements e
JOIN core.contexts c ON c.id=e.context_id AND c.tenant_id=e.tenant_id
WHERE e.module_id='condo.management' AND e.enabled AND c.kind IN ('master','partner')
ON CONFLICT(tenant_id,context_id,module_id) DO NOTHING;
ALTER TABLE core.module_entitlements FORCE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION core.provision_child(p_id uuid,p_name text,p_type text,p_color text,p_modules text[],p_correlation uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; parent core.contexts; child_kind text; actor uuid:=current_setting('app.user_id')::uuid; enabled_module text;
BEGIN
 info:=core.current_context_info();
 IF NOT (info->>'canProvision')::boolean THEN RAISE EXCEPTION 'Provisioning denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO parent FROM core.contexts WHERE id=(info->>'id')::uuid FOR UPDATE;
 child_kind:=CASE WHEN parent.kind='master' THEN 'partner' ELSE 'organization' END;
 IF child_kind='organization' AND (p_type IS NULL OR p_type NOT IN ('condominium','coworking','school','business','hospitality_flat')) THEN RAISE EXCEPTION 'Organization type required' USING ERRCODE='23514'; END IF;
 IF p_modules IS NULL OR (p_type='hospitality_flat' AND NOT ('condo.hospitality'=ANY(p_modules))) THEN RAISE EXCEPTION 'Modules required' USING ERRCODE='23514'; END IF;
 FOREACH enabled_module IN ARRAY p_modules LOOP
  IF NOT EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id=enabled_module) THEN RAISE EXCEPTION 'Module outside parent license' USING ERRCODE='42501'; END IF;
 END LOOP;
 INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,organization_type,brand_name,brand_color)
 VALUES(p_id,parent.tenant_id,child_kind,p_name,parent.id,CASE WHEN child_kind='organization' THEN p_type END,p_name,p_color);
 INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES(gen_random_uuid(),actor,parent.tenant_id,p_id,'owner');
 INSERT INTO core.module_entitlements(tenant_id,context_id,module_id,enabled) SELECT parent.tenant_id,p_id,module_id,true FROM unnest(p_modules) AS requested(module_id);
 IF child_kind='organization' AND 'condo.management'=ANY(p_modules) THEN
  INSERT INTO ops.condominiums(id,tenant_id,context_id,name,created_by) VALUES(gen_random_uuid(),parent.tenant_id,p_id,p_name,actor);
 END IF;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES(parent.tenant_id,parent.id,actor,'context.provisioned','Context',p_id::text,p_correlation,jsonb_build_object('kind',child_kind,'organizationType',p_type,'modules',p_modules,'ownerGrantedToCreator',true));
 RETURN jsonb_build_object('id',p_id,'name',p_name,'kind',child_kind,'organizationType',p_type,'status','active');
END $$;

CREATE FUNCTION flat.create_manager(p_name text,p_email text,p_salt text,p_hash text,p_params jsonb,p_units uuid[],p_correlation uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,flat AS $$
DECLARE info jsonb; uid uuid:=gen_random_uuid(); unit_id uuid; tenant uuid:=current_setting('app.tenant_id')::uuid; context uuid:=current_setting('app.context_id')::uuid; actor uuid:=current_setting('app.user_id')::uuid;
BEGIN
 info:=core.current_context_info();
 IF info->>'organizationType'<>'hospitality_flat' OR info->>'role' NOT IN ('owner','admin') OR NOT EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id='condo.hospitality') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 IF p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 2 AND 120 OR p_email IS NULL OR p_email<>lower(p_email) OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR length(p_email)>254 OR length(p_salt)<>32 OR length(p_hash)<>128 OR jsonb_typeof(p_params)<>'object' OR cardinality(p_units) NOT BETWEEN 1 AND 200 OR cardinality(p_units)<>(SELECT count(DISTINCT x) FROM unnest(p_units) x) THEN RAISE EXCEPTION 'Invalid manager' USING ERRCODE='22023'; END IF;
 IF (SELECT count(*) FROM flat.units WHERE tenant_id=tenant AND context_id=context AND id=ANY(p_units) AND status='active')<>cardinality(p_units) THEN RAISE EXCEPTION 'Invalid units' USING ERRCODE='22023'; END IF;
 INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params,initial_password_required) VALUES(uid,p_email,btrim(p_name),p_salt,p_hash,p_params,true);
 INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES(gen_random_uuid(),uid,tenant,context,'unit_manager');
 FOREACH unit_id IN ARRAY p_units LOOP
  INSERT INTO flat.unit_managers(id,tenant_id,context_id,unit_id,user_id,created_by) VALUES(gen_random_uuid(),tenant,context,unit_id,uid,actor);
 END LOOP;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES(tenant,context,actor,'flat.manager.created','User',uid::text,p_correlation,jsonb_build_object('units',cardinality(p_units)));
 RETURN uid;
END $$;

CREATE FUNCTION flat.list_managers() RETURNS TABLE(id uuid,user_id uuid,unit_id uuid,unit_code text,name text,email text,status text)
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,core,flat AS $$
DECLARE info jsonb;
BEGIN
 info:=core.current_context_info();
 IF info->>'organizationType'<>'hospitality_flat' OR info->>'role' NOT IN ('owner','admin') OR NOT EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id='condo.hospitality') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT m.id,m.user_id,m.unit_id,u.code,cu.name,cu.email,m.status FROM flat.unit_managers m JOIN flat.units u ON u.id=m.unit_id AND u.tenant_id=m.tenant_id AND u.context_id=m.context_id JOIN core.users cu ON cu.id=m.user_id WHERE m.tenant_id::text=current_setting('app.tenant_id') AND m.context_id::text=current_setting('app.context_id') ORDER BY cu.name,u.code;
END $$;
REVOKE ALL ON FUNCTION flat.create_manager(text,text,text,text,jsonb,uuid[],uuid),flat.list_managers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION flat.create_manager(text,text,text,text,jsonb,uuid[],uuid),flat.list_managers() TO noduos_app;
-- Preserve operational data and require an explicit migration for changes involving flats.
CREATE OR REPLACE FUNCTION core.manage_child(p_id uuid,p_action text,p_data jsonb,p_correlation uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; child core.contexts; tab record; found_records boolean;
BEGIN
 info:=core.current_context_info();
 IF NOT (info->>'canProvision')::boolean THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO child FROM core.contexts WHERE id=p_id AND parent_id=(info->>'id')::uuid AND tenant_id=(info->>'tenantId')::uuid AND deleted_at IS NULL FOR UPDATE;
 IF child.id IS NULL THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 IF p_action='edit' THEN
  IF child.kind='organization' AND child.organization_type IS DISTINCT FROM p_data->>'organizationType' AND (child.organization_type='hospitality_flat' OR p_data->>'organizationType'='hospitality_flat') THEN RAISE EXCEPTION 'Flat conversion requires explicit migration' USING ERRCODE='23514'; END IF;
  IF child.brand_version<>(p_data->>'version')::bigint THEN RAISE EXCEPTION 'Changed' USING ERRCODE='40001'; END IF;
  IF length(btrim(p_data->>'name')) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Name invalid' USING ERRCODE='23514'; END IF;
  UPDATE core.contexts SET name=btrim(p_data->>'name'),brand_name=CASE WHEN brand_name=child.name THEN btrim(p_data->>'name') ELSE brand_name END,organization_type=CASE WHEN kind='organization' THEN p_data->>'organizationType' ELSE organization_type END,brand_color=p_data->>'primaryColor',brand_secondary_color=p_data->>'secondaryColor',brand_tertiary_color=p_data->>'tertiaryColor',brand_logo_url=p_data->>'logoUrl',contact_details=p_data->'contact',brand_version=brand_version+1 WHERE id=p_id;
  UPDATE ops.condominiums SET name=btrim(p_data->>'name') WHERE context_id=p_id AND tenant_id=child.tenant_id AND name=child.name;
 ELSIF p_action='delete' THEN
  -- The child is already authorized above; scope the RLS check to that child and restore it immediately.
  PERFORM set_config('app.context_id',p_id::text,true);
  SELECT EXISTS(SELECT 1 FROM flat.units WHERE tenant_id=child.tenant_id AND context_id=p_id) OR EXISTS(SELECT 1 FROM flat.stays WHERE tenant_id=child.tenant_id AND context_id=p_id) INTO found_records;
  PERFORM set_config('app.context_id',info->>'id',true);
  IF found_records THEN RAISE EXCEPTION 'OPERATIONAL_DATA_EXIST' USING ERRCODE='P0001'; END IF;
  IF p_data->>'confirmation' IS DISTINCT FROM child.name THEN RAISE EXCEPTION 'Confirmation required' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM core.contexts WHERE parent_id=p_id AND deleted_at IS NULL) THEN RAISE EXCEPTION 'CHILDREN_EXIST' USING ERRCODE='P0001'; END IF;
  -- Check every operational table scoped by context; never leave external devices orphaned.
  FOR tab IN SELECT table_name FROM information_schema.columns WHERE table_schema='ops' AND column_name='context_id' AND table_name NOT IN ('settings','condominiums') LOOP
   EXECUTE format('SELECT EXISTS(SELECT 1 FROM ops.%I WHERE context_id=$1)',tab.table_name) INTO found_records USING p_id;
   IF found_records THEN RAISE EXCEPTION 'OPERATIONAL_DATA_EXIST' USING ERRCODE='P0001'; END IF;
  END LOOP;
  UPDATE core.contexts SET deleted_at=now(),status='suspended' WHERE id=p_id;
  UPDATE core.memberships SET status='suspended' WHERE context_id=p_id AND tenant_id=child.tenant_id;
  UPDATE core.user_sessions SET revoked_at=now() WHERE context_id=p_id AND revoked_at IS NULL;
 ELSE RAISE EXCEPTION 'Invalid operation' USING ERRCODE='22023'; END IF;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES(child.tenant_id,(info->>'id')::uuid,current_setting('app.user_id')::uuid,'context.'||p_action,'Context',p_id::text,p_correlation,jsonb_build_object('recoverable',p_action='delete'));
 RETURN jsonb_build_object('id',p_id,'success',true);
END $$;
