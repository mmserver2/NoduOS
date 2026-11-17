-- The application never receives general access to account-link records.
-- A manager may resolve only an active resident of an active unit in the
-- current licensed context, and only while that portal membership is active.
CREATE OR REPLACE FUNCTION voip.person_portal_user(p_person uuid,p_unit uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,core,ops,community,voip AS $$
DECLARE account_id uuid;
BEGIN
 IF COALESCE(core.current_context_info()->>'role','') NOT IN ('owner','admin')
    OR NOT EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip') THEN
  RAISE EXCEPTION 'Denied' USING ERRCODE='42501';
 END IF;
 SELECT link.user_id INTO account_id
 FROM ops.person_account_links link
 JOIN ops.people person ON person.id=link.person_id AND person.tenant_id=link.tenant_id AND person.context_id=link.context_id
 JOIN ops.spaces space ON space.id=person.unit_id AND space.tenant_id=person.tenant_id AND space.context_id=person.context_id
 JOIN community.locations location ON location.id=space.id AND location.tenant_id=space.tenant_id AND location.context_id=space.context_id AND location.kind IN ('unit','room')
 JOIN core.memberships membership ON membership.user_id=link.user_id AND membership.tenant_id=link.tenant_id AND membership.context_id=link.context_id AND membership.role='end_user' AND membership.status='active'
 WHERE person.id=p_person AND space.id=p_unit AND person.status='active' AND space.status='active'
   AND person.tenant_id::text=current_setting('app.tenant_id',true)
   AND person.context_id::text=current_setting('app.context_id',true);
 RETURN account_id;
END $$;
REVOKE ALL ON FUNCTION voip.person_portal_user(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION voip.person_portal_user(uuid,uuid) TO noduos_app;
