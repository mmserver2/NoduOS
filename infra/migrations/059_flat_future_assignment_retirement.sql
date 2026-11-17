CREATE FUNCTION flat.retire_future_assignments(p_agency uuid,p_correlation uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,flat,core AS $$
DECLARE info jsonb; removed integer; history jsonb;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind'<>'organization' OR info->>'organizationType'<>'hospitality_flat' OR info->>'role' NOT IN ('owner','admin') OR NOT EXISTS(
  SELECT 1 FROM flat.agencies a WHERE a.id=p_agency AND a.tenant_id=current_setting('app.tenant_id')::uuid AND a.context_id=current_setting('app.context_id')::uuid AND a.status='active'
 ) THEN RAISE EXCEPTION 'Agency scope denied' USING ERRCODE='42501'; END IF;
 WITH removed_rows AS (
  DELETE FROM flat.agency_assignments a WHERE a.agency_id=p_agency AND a.tenant_id=current_setting('app.tenant_id')::uuid AND a.context_id=current_setting('app.context_id')::uuid AND a.valid_from>now()
  RETURNING a.id,a.unit_id,a.agency_id,a.valid_from,a.valid_until,a.created_by,a.created_at
 ) SELECT count(*)::integer,coalesce(jsonb_agg(to_jsonb(removed_rows)),'[]'::jsonb) INTO removed,history FROM removed_rows;
 IF removed>0 THEN
  INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
  VALUES(current_setting('app.tenant_id')::uuid,current_setting('app.context_id')::uuid,current_setting('app.user_id')::uuid,'flat.future_assignments.retired','FlatAgency',p_agency::text,p_correlation,jsonb_build_object('assignments',history));
 END IF;
 RETURN removed;
END $$;
ALTER FUNCTION flat.retire_future_assignments(uuid,uuid) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION flat.retire_future_assignments(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION flat.retire_future_assignments(uuid,uuid) TO noduos_app;
