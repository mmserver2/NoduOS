SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='45s';
-- No existing people, units or grants are rewritten by this migration.
ALTER TABLE community.policies ADD COLUMN person_id uuid, ADD COLUMN managed_by_people boolean NOT NULL DEFAULT false;
ALTER TABLE community.policies ADD CONSTRAINT policy_person_scope_fk FOREIGN KEY(tenant_id,context_id,person_id) REFERENCES ops.people(tenant_id,context_id,id);
CREATE INDEX policy_person_scope ON community.policies(tenant_id,context_id,person_id) WHERE person_id IS NOT NULL;
ALTER TABLE ops.people ADD COLUMN actions_configured text[] NOT NULL DEFAULT ARRAY[]::text[];

CREATE FUNCTION core.partner_structure(p_child uuid,p_action text,p_input jsonb,p_cid uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops,community,cowork,flat AS $$
DECLARE info jsonb; child core.contexts; entry jsonb; item_id uuid; v_parent_id uuid; item_kind text; item_name text; item_capacity integer; b integer; n integer; block_id uuid; settings jsonb; unit_id uuid;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind'<>'partner' OR NOT coalesce((info->>'canProvision')::boolean,false) OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Partner required' USING ERRCODE='42501'; END IF;
 SELECT * INTO child FROM core.contexts WHERE id=p_child AND tenant_id=(info->>'tenantId')::uuid AND parent_id=(info->>'id')::uuid AND kind='organization' AND deleted_at IS NULL AND status='active' FOR UPDATE;
 IF child.id IS NULL THEN RAISE EXCEPTION 'Child outside partner' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(child.id::text,740162));
 IF p_action='initialize' THEN
  settings:=p_input;
  IF (settings->>'blocks')::integer NOT BETWEEN 0 AND 100 OR (settings->>'unitsPerBlock')::integer NOT BETWEEN 1 AND 500 OR greatest(1,(settings->>'blocks')::integer)*(settings->>'unitsPerBlock')::integer+(settings->>'blocks')::integer>1000 OR settings->>'unitKind' NOT IN ('unit','room') THEN RAISE EXCEPTION 'Invalid structure' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM ops.spaces WHERE tenant_id=child.tenant_id AND context_id=child.id) THEN RAISE EXCEPTION 'Structure already exists' USING ERRCODE='23514'; END IF;
  FOR b IN 1..greatest(1,(settings->>'blocks')::integer) LOOP
   block_id:=NULL;
   IF (settings->>'blocks')::integer>0 THEN
    block_id:=gen_random_uuid();INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) VALUES(block_id,child.tenant_id,child.id,'Bloco '||b,'active');
    INSERT INTO community.locations(id,tenant_id,context_id,kind) VALUES(block_id,child.tenant_id,child.id,'building');
   END IF;
   FOR n IN 1..(settings->>'unitsPerBlock')::integer LOOP
    unit_id:=gen_random_uuid();item_name:=CASE WHEN block_id IS NULL THEN '' ELSE 'Bloco '||b||' · ' END||CASE WHEN settings->>'unitKind'='room' THEN 'Sala ' ELSE 'Unidade ' END||n;
    INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) VALUES(unit_id,child.tenant_id,child.id,item_name,'active');
    INSERT INTO community.locations(id,tenant_id,context_id,parent_id,kind) VALUES(unit_id,child.tenant_id,child.id,block_id,settings->>'unitKind');
    IF child.organization_type='hospitality_flat' THEN INSERT INTO flat.units(id,tenant_id,context_id,code,name,created_by) VALUES(unit_id,child.tenant_id,child.id,'B'||b||'-'||n,item_name,current_setting('app.user_id')::uuid); END IF;
   END LOOP;
  END LOOP;
  IF coalesce((settings->>'reception')::boolean,false) THEN
   unit_id:=gen_random_uuid();INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) VALUES(unit_id,child.tenant_id,child.id,'Recepção','active');INSERT INTO community.locations(id,tenant_id,context_id,kind) VALUES(unit_id,child.tenant_id,child.id,'shared_area');
  END IF;
 ELSIF p_action IN ('add','edit') THEN
  item_id:=CASE WHEN p_action='add' THEN gen_random_uuid() ELSE (p_input->>'id')::uuid END;
  item_name:=btrim(p_input->>'name');item_kind:=p_input->>'kind';v_parent_id:=nullif(p_input->>'parentId','')::uuid;item_capacity:=(p_input->>'capacity')::integer;
  IF item_name IS NULL OR length(item_name) NOT BETWEEN 1 AND 120 OR item_kind IS NULL OR item_kind NOT IN ('building','unit','room','shared_area','parking','other') OR item_capacity IS NOT NULL AND item_capacity NOT BETWEEN 1 AND 100000 OR v_parent_id=item_id THEN RAISE EXCEPTION 'Invalid entry' USING ERRCODE='23514'; END IF;
  IF v_parent_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM community.locations WHERE id=v_parent_id AND tenant_id=child.tenant_id AND context_id=child.id) THEN RAISE EXCEPTION 'Parent outside child' USING ERRCODE='23514'; END IF;
  IF p_action='add' THEN
   INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) VALUES(item_id,child.tenant_id,child.id,item_name,'active');
   INSERT INTO community.locations(id,tenant_id,context_id,parent_id,kind,capacity) VALUES(item_id,child.tenant_id,child.id,v_parent_id,item_kind,item_capacity);
   IF child.organization_type='hospitality_flat' AND item_kind IN ('unit','room') THEN INSERT INTO flat.units(id,tenant_id,context_id,code,name,created_by) VALUES(item_id,child.tenant_id,child.id,left(item_id::text,8),item_name,current_setting('app.user_id')::uuid); END IF;
  ELSE
   INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) SELECT id,tenant_id,context_id,name,'active' FROM cowork.rooms WHERE id=item_id AND tenant_id=child.tenant_id AND context_id=child.id ON CONFLICT(id) DO NOTHING;
   INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) SELECT id,tenant_id,context_id,name,'active' FROM flat.units WHERE id=item_id AND tenant_id=child.tenant_id AND context_id=child.id ON CONFLICT(id) DO NOTHING;
   IF NOT EXISTS(SELECT 1 FROM ops.spaces WHERE id=item_id AND tenant_id=child.tenant_id AND context_id=child.id) THEN RAISE EXCEPTION 'Entry outside child' USING ERRCODE='42501'; END IF;
   IF item_kind NOT IN ('unit','room') AND EXISTS(SELECT 1 FROM ops.people person WHERE person.unit_id=item_id AND tenant_id=child.tenant_id AND context_id=child.id) THEN RAISE EXCEPTION 'Unit has residents' USING ERRCODE='23514'; END IF;
   UPDATE ops.spaces SET name=item_name WHERE id=item_id AND tenant_id=child.tenant_id AND context_id=child.id;
   INSERT INTO community.locations(id,tenant_id,context_id,parent_id,kind,capacity) VALUES(item_id,child.tenant_id,child.id,v_parent_id,item_kind,item_capacity) ON CONFLICT(id) DO UPDATE SET parent_id=excluded.parent_id,kind=excluded.kind,capacity=excluded.capacity;
   UPDATE cowork.rooms SET name=item_name,version=version+1 WHERE id=item_id AND tenant_id=child.tenant_id AND context_id=child.id;
   UPDATE flat.units SET name=item_name WHERE id=item_id AND tenant_id=child.tenant_id AND context_id=child.id;
  END IF;
 ELSIF p_action<>'list' THEN RAISE EXCEPTION 'Invalid action' USING ERRCODE='23514';
 END IF;
 IF p_action<>'list' THEN INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES(child.tenant_id,(info->>'id')::uuid,current_setting('app.user_id')::uuid,'partner.structure.'||p_action,'Context',child.id::text,p_cid,jsonb_build_object('spaceId',item_id)); END IF;
 RETURN jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(inventory) ORDER BY inventory.name) FROM (
 SELECT s.id,s.name,s.status,coalesce(l.kind,'other') AS kind,l.parent_id,l.capacity FROM ops.spaces s LEFT JOIN community.locations l ON l.id=s.id AND l.tenant_id=s.tenant_id AND l.context_id=s.context_id WHERE s.tenant_id=child.tenant_id AND s.context_id=child.id
 UNION ALL SELECT r.id,r.name,r.status,'room',NULL::uuid,NULL::integer FROM cowork.rooms r WHERE r.tenant_id=child.tenant_id AND r.context_id=child.id AND NOT EXISTS(SELECT 1 FROM ops.spaces s WHERE s.id=r.id)
 UNION ALL SELECT u.id,u.name,u.status,'unit',NULL::uuid,NULL::integer FROM flat.units u WHERE u.tenant_id=child.tenant_id AND u.context_id=child.id AND NOT EXISTS(SELECT 1 FROM ops.spaces s WHERE s.id=u.id) AND NOT EXISTS(SELECT 1 FROM cowork.rooms r WHERE r.id=u.id)
 ) inventory),'[]'::jsonb));
END $$;
ALTER FUNCTION core.partner_structure(uuid,text,jsonb,uuid) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.partner_structure(uuid,text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.partner_structure(uuid,text,jsonb,uuid) TO noduos_app;

CREATE FUNCTION core.save_person_actions(p_person uuid,p_input jsonb,p_cid uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops,community AS $$
DECLARE info jsonb; person ops.people; chosen uuid[]; permission_action text; role uuid; location uuid; ids uuid[];
BEGIN
 info:=core.current_context_info();
 IF info->>'kind'<>'organization' OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(current_setting('app.context_id'),740162));
 SELECT * INTO person FROM ops.people WHERE id=p_person AND tenant_id=(info->>'tenantId')::uuid AND context_id=(info->>'id')::uuid AND status='active' FOR UPDATE;
 IF person.id IS NULL THEN RAISE EXCEPTION 'Person unavailable' USING ERRCODE='23514'; END IF;
 IF person.person_kind IS NULL THEN RAISE EXCEPTION 'Save person profile first' USING ERRCODE='23514'; END IF;
 SELECT a.role_id INTO role FROM community.assignments a JOIN community.roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id AND r.context_id=a.context_id AND r.status='active' WHERE a.person_id=person.id AND a.tenant_id=person.tenant_id AND a.context_id=person.context_id AND a.source='people' AND a.status='active' ORDER BY a.valid_from DESC LIMIT 1;
 IF role IS NULL THEN RAISE EXCEPTION 'Binding required' USING ERRCODE='23514'; END IF;
 FOREACH permission_action IN ARRAY ARRAY['reserve','invite'] LOOP
  IF NOT p_input ? permission_action THEN CONTINUE; END IF;
  IF jsonb_typeof(p_input->permission_action)<>'array' OR jsonb_array_length(p_input->permission_action)>1000 THEN RAISE EXCEPTION 'Invalid grants' USING ERRCODE='23514'; END IF;
  SELECT coalesce(array_agg(value::uuid),ARRAY[]::uuid[]) INTO ids FROM jsonb_array_elements_text(p_input->permission_action);
  IF (SELECT count(*) FROM community.locations l JOIN ops.spaces s ON s.id=l.id AND s.tenant_id=l.tenant_id AND s.context_id=l.context_id WHERE l.id=ANY(ids) AND l.tenant_id=person.tenant_id AND l.context_id=person.context_id AND s.status='active')<>cardinality(ids) THEN RAISE EXCEPTION 'Invalid space' USING ERRCODE='23514'; END IF;
  IF permission_action='invite' AND EXISTS(SELECT 1 FROM unnest(ids) requested(id) WHERE NOT EXISTS(SELECT 1 FROM community.assignments a WHERE a.person_id=person.id AND a.tenant_id=person.tenant_id AND a.context_id=person.context_id AND a.location_id=requested.id AND a.status='active' AND a.source='people')) THEN RAISE EXCEPTION 'Invitation requires binding' USING ERRCODE='23514'; END IF;
  UPDATE community.policies SET status='inactive' WHERE tenant_id=person.tenant_id AND context_id=person.context_id AND person_id=person.id AND managed_by_people AND action=permission_action AND status='active';
  INSERT INTO community.policies(id,tenant_id,context_id,person_id,managed_by_people,role_id,location_id,action,effect)
  SELECT gen_random_uuid(),person.tenant_id,person.context_id,person.id,true,role,l.id,permission_action,CASE WHEN l.id=ANY(ids) THEN 'allow' ELSE 'deny' END FROM community.locations l JOIN ops.spaces s ON s.id=l.id AND s.tenant_id=l.tenant_id AND s.context_id=l.context_id WHERE l.tenant_id=person.tenant_id AND l.context_id=person.context_id AND s.status='active';
  IF permission_action='invite' THEN UPDATE community.assignments SET can_invite=true WHERE person_id=person.id AND tenant_id=person.tenant_id AND context_id=person.context_id AND source='people' AND status='active' AND location_id=ANY(ids); END IF;
 END LOOP;
 -- Existing general denials are retained and still take precedence.
 UPDATE ops.people SET actions_configured=ARRAY(SELECT DISTINCT unnest(person.actions_configured || ARRAY(SELECT jsonb_object_keys(p_input)))) WHERE id=person.id;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES(person.tenant_id,person.context_id,current_setting('app.user_id')::uuid,'person.permissions.updated','Person',person.id::text,p_cid,'{}'::jsonb);
END $$;
ALTER FUNCTION core.save_person_actions(uuid,jsonb,uuid) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.save_person_actions(uuid,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.save_person_actions(uuid,jsonb,uuid) TO noduos_app;

-- Editing identity or moving the primary unit must not silently erase saved choices.
ALTER FUNCTION core.save_person_profile(uuid,jsonb) RENAME TO save_person_profile_before_036;
CREATE FUNCTION core.save_person_profile(p_id uuid,p_input jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops,community AS $$
BEGIN
 PERFORM core.save_person_profile_before_036(p_id,p_input);
 UPDATE community.policies p SET role_id=a.role_id FROM community.assignments a WHERE p.person_id=p_id AND p.managed_by_people AND p.tenant_id::text=current_setting('app.tenant_id') AND p.context_id::text=current_setting('app.context_id') AND a.person_id=p_id AND a.tenant_id=p.tenant_id AND a.context_id=p.context_id AND a.source='people' AND a.status='active';
 UPDATE community.assignments a SET can_invite=true WHERE a.person_id=p_id AND a.tenant_id::text=current_setting('app.tenant_id') AND a.context_id::text=current_setting('app.context_id') AND a.source='people' AND a.status='active' AND EXISTS(SELECT 1 FROM community.policies p WHERE p.person_id=a.person_id AND p.tenant_id=a.tenant_id AND p.context_id=a.context_id AND p.location_id=a.location_id AND p.managed_by_people AND p.action='invite' AND p.effect='allow' AND p.status='active');
END $$;
ALTER FUNCTION core.save_person_profile(uuid,jsonb) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.save_person_profile(uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.save_person_profile(uuid,jsonb) TO noduos_app;
