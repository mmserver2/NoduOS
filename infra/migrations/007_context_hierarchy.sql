\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE noduos_owner;
-- Additive: existing pilot contexts and operational rows are not moved.
ALTER TABLE core.contexts ADD COLUMN parent_id uuid;
ALTER TABLE core.contexts ADD COLUMN organization_type text CHECK (organization_type IN ('condominium','coworking','school','business'));
ALTER TABLE core.contexts ADD COLUMN brand_name text CHECK (brand_name IS NULL OR char_length(brand_name) BETWEEN 2 AND 120);
ALTER TABLE core.contexts ADD COLUMN brand_color text CHECK (brand_color IS NULL OR brand_color ~ '^#[0-9a-fA-F]{6}$');
ALTER TABLE core.contexts ADD COLUMN brand_version bigint NOT NULL DEFAULT 1;
ALTER TABLE core.contexts ADD CONSTRAINT context_parent_same_tenant FOREIGN KEY (tenant_id,parent_id) REFERENCES core.contexts(tenant_id,id);
CREATE INDEX contexts_parent_idx ON core.contexts(tenant_id,parent_id);

CREATE FUNCTION core.check_context_parent() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,core AS $$
DECLARE parent_kind text;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.kind IS DISTINCT FROM OLD.kind) THEN
  RAISE EXCEPTION 'Context reparenting requires a separate audited migration' USING ERRCODE='23514';
 END IF;
 IF NEW.parent_id IS NOT NULL THEN
  SELECT kind INTO parent_kind FROM core.contexts WHERE id=NEW.parent_id AND tenant_id=NEW.tenant_id;
  IF NOT ((NEW.kind='partner' AND parent_kind='master') OR (NEW.kind='organization' AND parent_kind='partner')) THEN
   RAISE EXCEPTION 'Invalid context hierarchy' USING ERRCODE='23514';
  END IF;
 ELSIF NEW.kind='partner' THEN RAISE EXCEPTION 'Partner requires master' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER context_parent_guard BEFORE INSERT OR UPDATE OF parent_id,kind ON core.contexts FOR EACH ROW EXECUTE FUNCTION core.check_context_parent();

CREATE FUNCTION core.current_context_info() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,core AS $$
DECLARE ctx core.contexts; actor_role text; ancestor core.contexts; depth integer:=0;
BEGIN
 SELECT c.* INTO ctx FROM core.contexts c JOIN core.tenants t ON t.id=c.tenant_id AND t.status='active'
 WHERE c.id::text=current_setting('app.context_id',true) AND c.tenant_id::text=current_setting('app.tenant_id',true) AND c.status='active';
 SELECT m.role INTO actor_role FROM core.memberships m JOIN core.users u ON u.id=m.user_id AND u.status='active'
 WHERE m.tenant_id=ctx.tenant_id AND m.context_id=ctx.id AND m.user_id::text=current_setting('app.user_id',true) AND m.status='active';
 IF ctx.id IS NULL OR actor_role IS NULL THEN RAISE EXCEPTION 'Context denied' USING ERRCODE='42501';END IF;
 ancestor:=ctx;
 WHILE ancestor.parent_id IS NOT NULL LOOP
  depth:=depth+1;
  IF depth>2 THEN RAISE EXCEPTION 'Invalid hierarchy' USING ERRCODE='42501';END IF;
  SELECT * INTO ancestor FROM core.contexts WHERE id=ancestor.parent_id AND tenant_id=ctx.tenant_id AND status='active';
  IF ancestor.id IS NULL THEN RAISE EXCEPTION 'Ancestor inactive' USING ERRCODE='42501';END IF;
 END LOOP;
 RETURN jsonb_build_object('id',ctx.id,'name',ctx.name,'kind',ctx.kind,'parentId',ctx.parent_id,'organizationType',ctx.organization_type,'role',actor_role,'canProvision',actor_role IN ('owner','admin') AND ctx.kind IN ('master','partner'));
END $$;

CREATE FUNCTION core.effective_brand() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; ctx core.contexts; leaf core.contexts; legacy ops.settings; brand_name text; brand_color text; name_source text; color_source text;
BEGIN
 info:=core.current_context_info();
 SELECT * INTO ctx FROM core.contexts WHERE id=(info->>'id')::uuid;
 leaf:=ctx;
 LOOP
  IF brand_name IS NULL AND ctx.brand_name IS NOT NULL THEN brand_name:=ctx.brand_name;name_source:=ctx.name;END IF;
  IF brand_color IS NULL AND ctx.brand_color IS NOT NULL THEN brand_color:=ctx.brand_color;color_source:=ctx.name;END IF;
  -- Preserve old root settings; descendants use explicit overrides, not copied colors.
  IF ctx.parent_id IS NULL THEN
   SELECT * INTO legacy FROM ops.settings WHERE tenant_id=ctx.tenant_id AND context_id=ctx.id;
   IF brand_name IS NULL AND legacy.organization_name IS NOT NULL THEN brand_name:=legacy.organization_name;name_source:=ctx.name;END IF;
   IF brand_color IS NULL AND legacy.primary_color IS NOT NULL THEN brand_color:=legacy.primary_color;color_source:=ctx.name;END IF;
   EXIT;
  END IF;
  SELECT * INTO ctx FROM core.contexts WHERE id=ctx.parent_id AND tenant_id=leaf.tenant_id;
 END LOOP;
 RETURN jsonb_build_object('organization_name',coalesce(brand_name,leaf.name),'primary_color',coalesce(brand_color,'#00A37A'),'version',leaf.brand_version,
 'sources',jsonb_build_object('name',coalesce(name_source,leaf.name),'color',coalesce(color_source,'NodeOS')),
 'overrides',jsonb_build_object('organizationName',leaf.brand_name,'primaryColor',leaf.brand_color),'hasParent',leaf.parent_id IS NOT NULL);
END $$;

CREATE FUNCTION core.save_context_brand(p_name text,p_color text,p_version bigint,p_correlation uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; ctx core.contexts;
BEGIN
 info:=core.current_context_info();
 IF info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Brand write denied' USING ERRCODE='42501';END IF;
 SELECT * INTO ctx FROM core.contexts WHERE id=(info->>'id')::uuid FOR UPDATE;
 IF ctx.brand_version<>p_version OR p_version IS NULL THEN RAISE EXCEPTION 'Brand version conflict' USING ERRCODE='40001';END IF;
 UPDATE core.contexts SET brand_name=p_name,brand_color=p_color,brand_version=brand_version+1 WHERE id=ctx.id;
 -- Root legacy settings remain compatible with an application rollback.
 IF ctx.parent_id IS NULL THEN
  INSERT INTO ops.settings(tenant_id,context_id,organization_name,primary_color) VALUES(ctx.tenant_id,ctx.id,coalesce(p_name,ctx.name),coalesce(p_color,'#00A37A'))
  ON CONFLICT(tenant_id,context_id) DO UPDATE SET organization_name=excluded.organization_name,primary_color=excluded.primary_color,updated_at=now();
 END IF;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES(ctx.tenant_id,ctx.id,current_setting('app.user_id')::uuid,'brand.updated','Context',ctx.id::text,p_correlation,jsonb_build_object('version',ctx.brand_version+1,'inheritsColor',p_color IS NULL));
 RETURN core.effective_brand();
END $$;

CREATE FUNCTION core.context_children() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,core AS $$
DECLARE info jsonb; children jsonb;
BEGIN
 info:=core.current_context_info();
 IF NOT (info->>'canProvision')::boolean THEN RAISE EXCEPTION 'Provisioning denied' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'kind',c.kind,'organizationType',c.organization_type,'status',c.status) ORDER BY c.created_at),'[]'::jsonb) INTO children
 FROM core.contexts c WHERE c.parent_id=(info->>'id')::uuid AND c.tenant_id::text=current_setting('app.tenant_id');
 RETURN jsonb_build_object('context',info,'items',children);
END $$;

CREATE FUNCTION core.provision_child(p_id uuid,p_name text,p_type text,p_color text,p_modules text[],p_correlation uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; parent core.contexts; child_kind text; actor uuid:=current_setting('app.user_id')::uuid; enabled_module text;
BEGIN
 info:=core.current_context_info();
 IF NOT (info->>'canProvision')::boolean THEN RAISE EXCEPTION 'Provisioning denied' USING ERRCODE='42501';END IF;
 SELECT * INTO parent FROM core.contexts WHERE id=(info->>'id')::uuid FOR UPDATE;
 child_kind:=CASE WHEN parent.kind='master' THEN 'partner' ELSE 'organization' END;
 IF child_kind='organization' AND (p_type IS NULL OR p_type NOT IN ('condominium','coworking','school','business')) THEN RAISE EXCEPTION 'Organization type required' USING ERRCODE='23514';END IF;
 IF p_modules IS NULL THEN RAISE EXCEPTION 'Modules required' USING ERRCODE='23514';END IF;
 FOREACH enabled_module IN ARRAY p_modules LOOP
  IF NOT EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id=enabled_module) THEN
   RAISE EXCEPTION 'Module outside parent license' USING ERRCODE='42501';
  END IF;
 END LOOP;
 INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,organization_type,brand_name,brand_color)
 VALUES(p_id,parent.tenant_id,child_kind,p_name,parent.id,CASE WHEN child_kind='organization' THEN p_type END,p_name,p_color);
 -- The provisioning actor receives an explicit, audited child membership; no other account is granted access.
 INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES(gen_random_uuid(),actor,parent.tenant_id,p_id,'owner');
 INSERT INTO core.module_entitlements(tenant_id,context_id,module_id,enabled) SELECT parent.tenant_id,p_id,module_id,true FROM unnest(p_modules) AS requested(module_id);
 IF child_kind='organization' AND 'condo.management'=ANY(p_modules) THEN
  INSERT INTO ops.condominiums(id,tenant_id,context_id,name,created_by) VALUES(gen_random_uuid(),parent.tenant_id,p_id,p_name,actor);
 END IF;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES(parent.tenant_id,parent.id,actor,'context.provisioned','Context',p_id::text,p_correlation,jsonb_build_object('kind',child_kind,'organizationType',p_type,'modules',p_modules,'ownerGrantedToCreator',true));
 RETURN jsonb_build_object('id',p_id,'name',p_name,'kind',child_kind,'organizationType',p_type,'status','active');
END $$;

CREATE FUNCTION core.switch_context(p_session uuid,p_target uuid,p_old_hash text,p_access text,p_refresh text,p_access_ttl integer,p_refresh_ttl integer,p_correlation uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
DECLARE info jsonb; target core.contexts; locked_session core.user_sessions; original_context text:=current_setting('app.context_id');
BEGIN
 info:=core.current_context_info();
 SELECT * INTO locked_session FROM core.user_sessions WHERE id=p_session AND user_id=current_setting('app.user_id')::uuid AND tenant_id=current_setting('app.tenant_id')::uuid AND context_id=original_context::uuid AND access_token_hash=p_old_hash AND access_expires_at>now() AND revoked_at IS NULL FOR UPDATE;
 IF locked_session.id IS NULL THEN RAISE EXCEPTION 'Session changed' USING ERRCODE='42501';END IF;
 SELECT * INTO target FROM core.contexts WHERE id=p_target AND tenant_id=locked_session.tenant_id AND status='active';
 IF target.id IS NULL THEN RAISE EXCEPTION 'Target denied' USING ERRCODE='42501';END IF;
 PERFORM set_config('app.context_id',p_target::text,true);
 PERFORM core.current_context_info();
 PERFORM set_config('app.context_id',original_context,true);
 UPDATE core.user_sessions SET context_id=p_target,access_token_hash=p_access,refresh_token_hash=p_refresh,access_expires_at=now()+make_interval(secs=>p_access_ttl),refresh_expires_at=now()+make_interval(secs=>p_refresh_ttl),last_seen_at=now() WHERE id=p_session;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES(locked_session.tenant_id,original_context::uuid,locked_session.user_id,'auth.context.switched','Context',p_target::text,p_correlation,'{}');
END $$;

REVOKE ALL ON FUNCTION core.check_context_parent(),core.current_context_info(),core.effective_brand(),core.save_context_brand(text,text,bigint,uuid),core.context_children(),core.provision_child(uuid,text,text,text,text[],uuid),core.switch_context(uuid,uuid,text,text,text,integer,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.current_context_info(),core.effective_brand(),core.save_context_brand(text,text,bigint,uuid),core.context_children(),core.provision_child(uuid,text,text,text,text[],uuid),core.switch_context(uuid,uuid,text,text,text,integer,integer,uuid) TO noduos_app;
CREATE FUNCTION core.effective_modules() RETURNS TABLE(module_id text) LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,core AS $$
DECLARE info jsonb;
BEGIN
 info:=core.current_context_info();
 RETURN QUERY WITH RECURSIVE lineage AS (
  SELECT c.id,c.tenant_id,c.parent_id FROM core.contexts c WHERE c.id=(info->>'id')::uuid
  UNION ALL SELECT c.id,c.tenant_id,c.parent_id FROM core.contexts c JOIN lineage l ON c.id=l.parent_id AND c.tenant_id=l.tenant_id
 ) SELECT e.module_id FROM core.module_entitlements e JOIN lineage l ON l.id=e.context_id AND l.tenant_id=e.tenant_id
 WHERE e.enabled GROUP BY e.module_id HAVING count(*)=(SELECT count(*) FROM lineage);
END $$;
REVOKE ALL ON FUNCTION core.effective_modules() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.effective_modules() TO noduos_app;
COMMIT;
