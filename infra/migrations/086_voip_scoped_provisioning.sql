-- Lease work only for an environment whose own desk has been provisioned.
-- The signed internal bridge chooses the context; this does not authorize
-- application users to select another customer's context.
CREATE OR REPLACE FUNCTION voip.nodevoice_next_provisioning_for_context(p_context uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'core', 'voip'
AS $function$
DECLARE item record;
BEGIN
 IF p_context IS NULL THEN RAISE EXCEPTION 'Context required' USING ERRCODE='22023'; END IF;
 WITH candidate AS (
  SELECT j.request_id FROM voip.provisioning_jobs j
  JOIN voip.extension_requests r ON r.id=j.request_id
  WHERE r.context_id=p_context AND r.status IN ('pending','provisioning')
    AND (j.state='pending' OR (j.state='leased' AND j.lease_until<now()))
    AND j.attempts<3
  ORDER BY j.created_at FOR UPDATE OF j SKIP LOCKED LIMIT 1
 ), leased AS (
  UPDATE voip.provisioning_jobs j SET state='leased',attempts=attempts+1,
   last_attempt_at=now(),lease_until=now()+interval '90 seconds',updated_at=now()
  FROM candidate c WHERE j.request_id=c.request_id RETURNING j.request_id
 )
 SELECT r.id,r.tenant_id,r.context_id,r.unit_id,r.person_id,r.display_name,r.dial_code,r.mobile,j.attempts
 INTO item FROM leased l JOIN voip.extension_requests r ON r.id=l.request_id
 JOIN voip.provisioning_jobs j ON j.request_id=l.request_id;
 IF item.id IS NULL THEN RETURN NULL; END IF;
 UPDATE voip.extension_requests SET status='provisioning',activation_error=NULL,version=version+1 WHERE id=item.id AND status='pending';
 RETURN jsonb_build_object('requestId',item.id,'tenantId',item.tenant_id,'contextId',item.context_id,
  'unitId',item.unit_id,'personId',item.person_id,'name',item.display_name,'dialCode',item.dial_code,
  'mobile',item.mobile,'attempt',item.attempts);
END $function$;
REVOKE ALL ON FUNCTION voip.nodevoice_next_provisioning_for_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION voip.nodevoice_next_provisioning_for_context(uuid) TO noduos_app;
