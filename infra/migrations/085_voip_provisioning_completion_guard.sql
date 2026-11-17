-- A delayed worker cannot reactivate a cancelled request or complete work
-- without a current lease. Existing active completions stay idempotent.
CREATE OR REPLACE FUNCTION voip.nodevoice_complete_provisioning(p_request uuid, p_success boolean, p_detail text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'core', 'voip'
AS $function$
DECLARE
 row voip.extension_requests;
 job voip.provisioning_jobs;
 clean text:=left(coalesce(nullif(trim(p_detail),''),'NodeVoice não confirmou a ativação.'),180);
BEGIN
 SELECT r.* INTO row FROM voip.extension_requests r WHERE r.id=p_request FOR UPDATE;
 IF row.id IS NULL THEN RAISE EXCEPTION 'Unknown request' USING ERRCODE='22023'; END IF;
 SELECT j.* INTO job FROM voip.provisioning_jobs j WHERE j.request_id=p_request FOR UPDATE;
 IF job.request_id IS NULL THEN RAISE EXCEPTION 'Unknown provisioning job' USING ERRCODE='22023'; END IF;
 IF row.status='active' AND job.state='active' AND p_success IS TRUE THEN
  RETURN jsonb_build_object('requestId',row.id,'state','active','idempotent',true);
 END IF;
 IF row.status<>'provisioning' OR job.state<>'leased' OR job.lease_until IS NULL OR job.lease_until<=now() THEN
  RAISE EXCEPTION 'Provisioning request is no longer leased' USING ERRCODE='55000';
 END IF;
 IF p_success IS TRUE AND p_detail<>'verified' THEN
  RAISE EXCEPTION 'Provisioning verification required' USING ERRCODE='22023';
 END IF;
 IF p_success IS TRUE THEN
  UPDATE voip.extension_requests SET status='active',activated_at=now(),activation_error=NULL,version=version+1 WHERE id=row.id;
  UPDATE voip.provisioning_jobs SET state='active',lease_until=NULL,completed_at=now(),last_error=NULL,updated_at=now() WHERE request_id=row.id;
  INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
   VALUES(row.tenant_id,row.context_id,NULL,'nodevoice.provisioning.activated','VoipExtensionRequest',row.id::text,gen_random_uuid(),jsonb_build_object('dialCode',row.dial_code));
  RETURN jsonb_build_object('requestId',row.id,'state','active','idempotent',false);
 END IF;
 UPDATE voip.extension_requests SET status='failed',activation_error=clean,version=version+1 WHERE id=row.id;
 UPDATE voip.provisioning_jobs SET state='failed',lease_until=NULL,last_error=clean,updated_at=now() WHERE request_id=row.id;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
  VALUES(row.tenant_id,row.context_id,NULL,'nodevoice.provisioning.failed','VoipExtensionRequest',row.id::text,gen_random_uuid(),jsonb_build_object('dialCode',row.dial_code));
 RETURN jsonb_build_object('requestId',row.id,'state','failed', 'idempotent',false);
END $function$;
