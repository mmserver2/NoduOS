-- Returns only a boolean; managers may inspect eligibility solely in the
-- current context and only when the VoIP module is enabled there.
CREATE OR REPLACE FUNCTION voip.desk_user_is_eligible(p_user uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,core AS $$
DECLARE info jsonb;
BEGIN
 info:=core.current_context_info();
 IF info->>'role' NOT IN ('owner','admin') OR NOT EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip') THEN
  RAISE EXCEPTION 'Denied' USING ERRCODE='42501';
 END IF;
 RETURN EXISTS(SELECT 1 FROM core.memberships m JOIN core.users u ON u.id=m.user_id AND u.status='active'
  WHERE m.user_id=p_user AND m.tenant_id::text=current_setting('app.tenant_id',true)
    AND m.context_id::text=current_setting('app.context_id',true) AND m.status='active'
    AND m.role='end_user' AND core.person_access_current(m.user_id,m.tenant_id,m.context_id));
END $$;
REVOKE ALL ON FUNCTION voip.desk_user_is_eligible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION voip.desk_user_is_eligible(uuid) TO noduos_app;
