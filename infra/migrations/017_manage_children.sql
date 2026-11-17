BEGIN;
ALTER TABLE core.contexts ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE core.contexts ADD COLUMN IF NOT EXISTS contact_details jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE OR REPLACE FUNCTION core.context_children() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
DECLARE info jsonb; children jsonb;
BEGIN
 info:=core.current_context_info();
 IF NOT (info->>'canProvision')::boolean THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'kind',c.kind,'organizationType',c.organization_type,'status',c.status,'version',c.brand_version,'primaryColor',c.brand_color,'secondaryColor',c.brand_secondary_color,'tertiaryColor',c.brand_tertiary_color,'logoUrl',c.brand_logo_url,'contact',c.contact_details) ORDER BY c.created_at),'[]'::jsonb) INTO children FROM core.contexts c WHERE c.parent_id=(info->>'id')::uuid AND c.tenant_id::text=current_setting('app.tenant_id') AND c.deleted_at IS NULL;
 RETURN jsonb_build_object('context',info,'items',children);
END $$;
CREATE OR REPLACE FUNCTION core.manage_child(p_id uuid,p_action text,p_data jsonb,p_correlation uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; child core.contexts; tab record; found_records boolean;
BEGIN
 info:=core.current_context_info();
 IF NOT (info->>'canProvision')::boolean THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO child FROM core.contexts WHERE id=p_id AND parent_id=(info->>'id')::uuid AND tenant_id=(info->>'tenantId')::uuid AND deleted_at IS NULL FOR UPDATE;
 IF child.id IS NULL THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 IF p_action='edit' THEN
  IF child.brand_version<>(p_data->>'version')::bigint THEN RAISE EXCEPTION 'Changed' USING ERRCODE='40001'; END IF;
  IF length(btrim(p_data->>'name')) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Name invalid' USING ERRCODE='23514'; END IF;
  UPDATE core.contexts SET name=btrim(p_data->>'name'),brand_name=CASE WHEN brand_name=child.name THEN btrim(p_data->>'name') ELSE brand_name END,organization_type=CASE WHEN kind='organization' THEN p_data->>'organizationType' ELSE organization_type END,brand_color=p_data->>'primaryColor',brand_secondary_color=p_data->>'secondaryColor',brand_tertiary_color=p_data->>'tertiaryColor',brand_logo_url=p_data->>'logoUrl',contact_details=p_data->'contact',brand_version=brand_version+1 WHERE id=p_id;
  UPDATE ops.condominiums SET name=btrim(p_data->>'name') WHERE context_id=p_id AND tenant_id=child.tenant_id AND name=child.name;
 ELSIF p_action='delete' THEN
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
ALTER FUNCTION core.manage_child(uuid,text,jsonb,uuid) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.manage_child(uuid,text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.manage_child(uuid,text,jsonb,uuid) TO noduos_app;
COMMIT;
