-- Candidate list for managers in the active environment. No password, phone,
-- token, or records from another environment are returned.
CREATE OR REPLACE FUNCTION voip.desk_candidates()
RETURNS TABLE(user_id uuid,user_name text) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,core AS $$
DECLARE info jsonb;
BEGIN
 info:=core.current_context_info();
 IF info->>'role' NOT IN ('owner','admin') OR NOT EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip') THEN
  RAISE EXCEPTION 'Denied' USING ERRCODE='42501';
 END IF;
 RETURN QUERY SELECT u.id,u.name FROM core.memberships m JOIN core.users u ON u.id=m.user_id AND u.status='active'
  WHERE m.tenant_id::text=current_setting('app.tenant_id',true) AND m.context_id::text=current_setting('app.context_id',true)
   AND m.role='end_user' AND m.status='active' AND core.person_access_current(m.user_id,m.tenant_id,m.context_id)
  ORDER BY u.name,u.id LIMIT 500;
END $$;
REVOKE ALL ON FUNCTION voip.desk_candidates() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION voip.desk_candidates() TO noduos_app;
