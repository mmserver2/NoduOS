\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE noduos_owner;

-- A request is not an active PBX endpoint.  Activation is confirmed only by
-- the signed NodeVoice agent after it has applied and tested the route.
ALTER TABLE voip.extension_requests DROP CONSTRAINT IF EXISTS extension_requests_status_check;
ALTER TABLE voip.extension_requests ADD CONSTRAINT extension_requests_status_check
 CHECK(status IN ('pending','provisioning','active','failed','cancelled'));
ALTER TABLE voip.extension_requests ADD COLUMN IF NOT EXISTS activated_at timestamptz;
ALTER TABLE voip.extension_requests ADD COLUMN IF NOT EXISTS activation_error text
 CHECK(activation_error IS NULL OR char_length(activation_error)<=180);

DROP INDEX IF EXISTS voip.voip_request_active_dial;
DROP INDEX IF EXISTS voip.voip_request_active_person;
CREATE UNIQUE INDEX voip_request_active_dial ON voip.extension_requests(tenant_id,context_id,dial_code)
 WHERE status IN ('pending','provisioning','active');
CREATE UNIQUE INDEX voip_request_active_person ON voip.extension_requests(tenant_id,context_id,unit_id,person_id)
 WHERE status IN ('pending','provisioning','active');

CREATE TABLE IF NOT EXISTS voip.provisioning_jobs (
 request_id uuid PRIMARY KEY REFERENCES voip.extension_requests(id) ON DELETE CASCADE,
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','leased','active','failed','cancelled')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0 AND attempts<=3),
 lease_until timestamptz,
 last_attempt_at timestamptz,
 completed_at timestamptz,
 last_error text CHECK(last_error IS NULL OR char_length(last_error)<=180),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS voip_provisioning_next ON voip.provisioning_jobs(state,lease_until,created_at);
ALTER TABLE voip.provisioning_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE voip.provisioning_jobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS voip_provisioning_read ON voip.provisioning_jobs;
CREATE POLICY voip_provisioning_read ON voip.provisioning_jobs FOR SELECT
 USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)
 AND core.current_context_info()->>'role' IN ('owner','admin','operator','viewer'));

CREATE OR REPLACE FUNCTION voip.enqueue_provisioning(p_request uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,voip AS $$
DECLARE row voip.extension_requests; info jsonb;
BEGIN
 info:=core.current_context_info();
 IF info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO row FROM voip.extension_requests WHERE id=p_request
  AND tenant_id::text=current_setting('app.tenant_id') AND context_id::text=current_setting('app.context_id') FOR UPDATE;
 IF row.id IS NULL OR row.status<>'pending' THEN RAISE EXCEPTION 'Invalid request' USING ERRCODE='22023'; END IF;
 INSERT INTO voip.provisioning_jobs(request_id,tenant_id,context_id) VALUES(row.id,row.tenant_id,row.context_id)
 ON CONFLICT(request_id) DO NOTHING;
END $$;

-- Called only through the HMAC-authenticated NodeVoice bridge. It deliberately
-- returns no password; the credential is carried separately in a protected
-- route store on the NodeOS host.
CREATE OR REPLACE FUNCTION voip.nodevoice_next_provisioning()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,voip AS $$
DECLARE item record;
BEGIN
 WITH candidate AS (
  SELECT j.request_id FROM voip.provisioning_jobs j JOIN voip.extension_requests r ON r.id=j.request_id
  WHERE r.status IN ('pending','provisioning') AND (j.state='pending' OR (j.state='leased' AND j.lease_until<now()))
   AND j.attempts<3 ORDER BY j.created_at FOR UPDATE OF j SKIP LOCKED LIMIT 1
 ), leased AS (
  UPDATE voip.provisioning_jobs j SET state='leased',attempts=attempts+1,last_attempt_at=now(),lease_until=now()+interval '90 seconds',updated_at=now()
  FROM candidate c WHERE j.request_id=c.request_id RETURNING j.request_id
 )
 SELECT r.id,r.tenant_id,r.context_id,r.unit_id,r.person_id,r.display_name,r.dial_code,r.mobile,j.attempts
 INTO item FROM leased l JOIN voip.extension_requests r ON r.id=l.request_id JOIN voip.provisioning_jobs j ON j.request_id=l.request_id;
 IF item.id IS NULL THEN RETURN NULL; END IF;
 UPDATE voip.extension_requests SET status='provisioning',activation_error=NULL,version=version+1 WHERE id=item.id AND status='pending';
 RETURN jsonb_build_object('requestId',item.id,'tenantId',item.tenant_id,'contextId',item.context_id,'unitId',item.unit_id,'personId',item.person_id,'name',item.display_name,'dialCode',item.dial_code,'mobile',item.mobile,'attempt',item.attempts);
END $$;

CREATE OR REPLACE FUNCTION voip.nodevoice_complete_provisioning(p_request uuid,p_success boolean,p_detail text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,voip AS $$
DECLARE row voip.extension_requests; clean text:=left(coalesce(nullif(trim(p_detail),''),'NodeVoice não confirmou a ativação.'),180);
BEGIN
 SELECT r.* INTO row FROM voip.extension_requests r JOIN voip.provisioning_jobs j ON j.request_id=r.id WHERE r.id=p_request FOR UPDATE;
 IF row.id IS NULL THEN RAISE EXCEPTION 'Unknown request' USING ERRCODE='22023'; END IF;
 IF row.status='active' THEN RETURN jsonb_build_object('requestId',row.id,'state','active','idempotent',true); END IF;
 IF p_success THEN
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
 RETURN jsonb_build_object('requestId',row.id,'state','failed','idempotent',false);
END $$;

REVOKE ALL ON FUNCTION voip.enqueue_provisioning(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION voip.nodevoice_next_provisioning() FROM PUBLIC;
REVOKE ALL ON FUNCTION voip.nodevoice_complete_provisioning(uuid,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION voip.enqueue_provisioning(uuid) TO noduos_app;
GRANT EXECUTE ON FUNCTION voip.nodevoice_next_provisioning() TO noduos_app;
GRANT EXECUTE ON FUNCTION voip.nodevoice_complete_provisioning(uuid,boolean,text) TO noduos_app;
COMMIT;
