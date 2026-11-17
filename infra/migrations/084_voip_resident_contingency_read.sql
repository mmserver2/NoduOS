-- A resident may read only the calling policy for their own active request.
-- Numbers are exposed only inside the authenticated server-side call route.
CREATE POLICY unit_call_policy_resident_read ON voip.unit_call_policies FOR SELECT
 USING (tenant_id::text=current_setting('app.tenant_id',true)
  AND context_id::text=current_setting('app.context_id',true)
  AND CASE WHEN core.current_context_info()->>'role'='end_user' THEN EXISTS (
    SELECT 1 FROM voip.extension_requests r
    WHERE r.tenant_id=unit_call_policies.tenant_id AND r.context_id=unit_call_policies.context_id
      AND r.unit_id=unit_call_policies.unit_id AND r.status='active'
      AND r.person_id::text=core.portal_self()->'person'->>'id'
  ) ELSE false END);
