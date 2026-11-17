-- A pending or failed request must never authorize a managed SIP route.
-- This function reveals only a boolean and requires the active tenant/context.
-- The API authorizes a resident in their own session. Forced RLS also applies
-- to the function owner, so allow that resident to read only their own row.
CREATE POLICY voip_request_read_own_voice ON voip.extension_requests FOR SELECT
 USING (tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND CASE WHEN core.current_context_info()->>'role'='end_user'
     THEN core.portal_self()->'person'->>'id'=person_id::text ELSE false END);
CREATE POLICY voip_provisioning_read_own_voice ON voip.provisioning_jobs FOR SELECT
 USING (tenant_id::text=current_setting('app.tenant_id',true)
   AND context_id::text=current_setting('app.context_id',true)
   AND EXISTS (SELECT 1 FROM voip.extension_requests r WHERE r.id=request_id
      AND r.tenant_id=voip.provisioning_jobs.tenant_id
      AND r.context_id=voip.provisioning_jobs.context_id
      AND CASE WHEN core.current_context_info()->>'role'='end_user'
        THEN core.portal_self()->'person'->>'id'=r.person_id::text ELSE false END));
CREATE OR REPLACE FUNCTION voip.nodevoice_route_is_active(
 p_request uuid,p_tenant uuid,p_context uuid,p_person uuid,p_unit uuid,p_extension text
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,voip AS $$
 SELECT p_tenant::text=current_setting('app.tenant_id',true)
    AND p_context::text=current_setting('app.context_id',true)
    AND EXISTS (
      SELECT 1 FROM voip.extension_requests r
      JOIN voip.provisioning_jobs j ON j.request_id=r.id
      WHERE r.id=p_request AND r.tenant_id=p_tenant AND r.context_id=p_context
        AND r.person_id=p_person AND r.unit_id=p_unit AND r.dial_code=p_extension
        AND r.status='active' AND j.state='active'
    );
$$;
REVOKE ALL ON FUNCTION voip.nodevoice_route_is_active(uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION voip.nodevoice_route_is_active(uuid,uuid,uuid,uuid,uuid,text) TO noduos_app;
