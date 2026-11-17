SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='45s';
ALTER TABLE core.contexts ADD COLUMN structure_layout text CHECK(structure_layout IN ('vertical','horizontal','mixed'));
ALTER FUNCTION core.partner_structure(uuid,text,jsonb,uuid) RENAME TO partner_structure_before_037;
-- Preserve the existing scoped writer, identifiers, audit and catalog integration.
CREATE FUNCTION core.partner_structure(p_child uuid,p_action text,p_input jsonb,p_cid uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops,community,cowork,flat AS $$
DECLARE result jsonb; info jsonb; child core.contexts; entry jsonb; label text; parent uuid; n integer; item_kind text; names jsonb; inventory jsonb; requested_layout text;
BEGIN
 -- Authorize and lock the direct child before any read or mutation.
 result:=core.partner_structure_before_037(p_child,'list','{}',p_cid);
 info:=core.current_context_info();
 SELECT * INTO child FROM core.contexts WHERE id=p_child AND tenant_id=(info->>'tenantId')::uuid;
 requested_layout:=p_input->>'layout';
 IF requested_layout IS NOT NULL AND requested_layout NOT IN ('vertical','horizontal','mixed') THEN RAISE EXCEPTION 'Invalid layout' USING ERRCODE='23514'; END IF;
 IF p_action='configure' THEN
  IF requested_layout IS NULL THEN RAISE EXCEPTION 'Layout required' USING ERRCODE='23514'; END IF;
  UPDATE core.contexts SET structure_layout=requested_layout WHERE id=child.id AND tenant_id=child.tenant_id;
  INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES(child.tenant_id,(info->>'id')::uuid,current_setting('app.user_id')::uuid,'partner.structure.configure','Context',child.id::text,p_cid,jsonb_build_object('layout',requested_layout));
 ELSIF p_action='initialize' AND (p_input->>'unitsPerBlock')::integer=0 THEN
  IF jsonb_typeof(p_input->'blocks')<>'number' OR (p_input->>'blocks')::integer NOT BETWEEN 0 AND 100 OR p_input->>'unitKind' NOT IN ('unit','room') OR jsonb_array_length(result->'items')>0 THEN RAISE EXCEPTION 'Invalid initial structure' USING ERRCODE='23514'; END IF;
  FOR n IN 1..(p_input->>'blocks')::integer LOOP
   result:=core.partner_structure_before_037(p_child,'add',jsonb_build_object('name','Bloco '||n,'kind','building'),p_cid);
  END LOOP;
  IF coalesce((p_input->>'reception')::boolean,false) THEN result:=core.partner_structure_before_037(p_child,'add','{"name":"Recepção","kind":"shared_area"}',p_cid); END IF;
 ELSIF p_action='batch' THEN
  names:=p_input->'names';item_kind:=p_input->>'kind';parent:=nullif(p_input->>'parentId','')::uuid;
  IF names IS NULL OR jsonb_typeof(names)<>'array' THEN RAISE EXCEPTION 'Names required' USING ERRCODE='23514'; END IF;
  IF jsonb_array_length(names) NOT BETWEEN 1 AND 500 OR item_kind IS NULL OR item_kind NOT IN ('building','unit','room') OR item_kind='building' AND (parent IS NOT NULL OR jsonb_array_length(names)>100) THEN RAISE EXCEPTION 'Invalid batch' USING ERRCODE='23514'; END IF;
  IF parent IS NOT NULL AND NOT EXISTS(SELECT 1 FROM community.locations WHERE id=parent AND tenant_id=child.tenant_id AND context_id=child.id AND kind='building') THEN RAISE EXCEPTION 'Parent must be a block in this client' USING ERRCODE='23514'; END IF;
  IF (SELECT count(*) FROM ops.spaces WHERE tenant_id=child.tenant_id AND context_id=child.id)+jsonb_array_length(names)>1000 THEN RAISE EXCEPTION 'Structure limit reached' USING ERRCODE='23514'; END IF;
  IF item_kind='building' AND (SELECT count(*) FROM community.locations WHERE tenant_id=child.tenant_id AND context_id=child.id AND kind='building')+jsonb_array_length(names)>100 THEN RAISE EXCEPTION 'Block limit reached' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(names) x WHERE jsonb_typeof(x)<>'string' OR length(btrim(x#>>'{}')) NOT BETWEEN 1 AND 120) OR (SELECT count(DISTINCT lower(btrim(value))) FROM jsonb_array_elements_text(names))<>jsonb_array_length(names) THEN RAISE EXCEPTION 'Invalid or duplicate names' USING ERRCODE='23514'; END IF;
  FOR label IN SELECT btrim(value) FROM jsonb_array_elements_text(names) LOOP
   IF EXISTS(SELECT 1 FROM ops.spaces s LEFT JOIN community.locations l ON l.id=s.id WHERE s.tenant_id=child.tenant_id AND s.context_id=child.id AND l.parent_id IS NOT DISTINCT FROM parent AND lower(btrim(s.name))=lower(label)) THEN RAISE EXCEPTION 'Duplicate sibling name' USING ERRCODE='23505'; END IF;
   result:=core.partner_structure_before_037(p_child,'add',jsonb_build_object('name',label,'kind',item_kind,'parentId',parent),p_cid);
  END LOOP;
 ELSIF p_action IN ('add','edit') THEN
  parent:=nullif(p_input->>'parentId','')::uuid;item_kind:=p_input->>'kind';
  IF item_kind='building' AND parent IS NOT NULL OR parent IS NOT NULL AND NOT EXISTS(SELECT 1 FROM community.locations WHERE id=parent AND tenant_id=child.tenant_id AND context_id=child.id AND kind='building') THEN RAISE EXCEPTION 'Parent must be a block in this client' USING ERRCODE='23514'; END IF;
  IF p_action='edit' AND item_kind<>'building' AND EXISTS(SELECT 1 FROM community.locations WHERE parent_id=(p_input->>'id')::uuid AND tenant_id=child.tenant_id AND context_id=child.id) THEN RAISE EXCEPTION 'Block has children' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM ops.spaces s LEFT JOIN community.locations l ON l.id=s.id WHERE s.tenant_id=child.tenant_id AND s.context_id=child.id AND s.id IS DISTINCT FROM nullif(p_input->>'id','')::uuid AND l.parent_id IS NOT DISTINCT FROM parent AND lower(btrim(s.name))=lower(btrim(p_input->>'name'))) THEN RAISE EXCEPTION 'Duplicate sibling name' USING ERRCODE='23505'; END IF;
  result:=core.partner_structure_before_037(p_child,p_action,p_input,p_cid);
 ELSE
  result:=core.partner_structure_before_037(p_child,p_action,p_input,p_cid);
 END IF;
 IF p_action='initialize' THEN UPDATE core.contexts SET structure_layout=coalesce(requested_layout,'vertical') WHERE id=child.id AND tenant_id=child.tenant_id; END IF;
 -- Count distinct active people per unit and per block, without exposing personal data to the portfolio.
 WITH bindings AS (
  SELECT a.location_id,p.id FROM community.assignments a JOIN ops.people p ON p.id=a.person_id AND p.tenant_id=a.tenant_id AND p.context_id=a.context_id WHERE a.tenant_id=child.tenant_id AND a.context_id=child.id AND a.status='active' AND p.status='active' AND a.valid_from<=now() AND (a.valid_until IS NULL OR a.valid_until>now()) AND (p.valid_from IS NULL OR p.valid_from<=now()) AND (p.valid_until IS NULL OR p.valid_until>now())
  UNION SELECT p.unit_id,p.id FROM ops.people p WHERE p.tenant_id=child.tenant_id AND p.context_id=child.id AND p.unit_id IS NOT NULL AND p.status='active' AND (p.valid_from IS NULL OR p.valid_from<=now()) AND (p.valid_until IS NULL OR p.valid_until>now())
 ) SELECT coalesce(jsonb_agg(i||jsonb_build_object('users',(SELECT count(DISTINCT b.id) FROM bindings b WHERE b.location_id=(i->>'id')::uuid OR i->>'kind'='building' AND b.location_id IN (SELECT l.id FROM community.locations l WHERE l.parent_id=(i->>'id')::uuid AND l.tenant_id=child.tenant_id AND l.context_id=child.id))) ORDER BY i->>'name'),'[]') INTO inventory FROM jsonb_array_elements(result->'items') i;
 RETURN result||jsonb_build_object('items',inventory,'layout',(SELECT structure_layout FROM core.contexts WHERE id=child.id),'organizationType',child.organization_type);
END $$;
ALTER FUNCTION core.partner_structure(uuid,text,jsonb,uuid) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.partner_structure(uuid,text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.partner_structure(uuid,text,jsonb,uuid) TO noduos_app;
-- Only the new validated entry point may invoke the previous writer.
REVOKE ALL ON FUNCTION core.partner_structure_before_037(uuid,text,jsonb,uuid) FROM PUBLIC,noduos_app;
