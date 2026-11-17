
CREATE TABLE voip.entry_jobs (
 entry_id uuid PRIMARY KEY REFERENCES voip.entries(id) ON DELETE CASCADE,
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','leased','active','failed')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 lease_token uuid,
 lease_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (tenant_id,context_id) REFERENCES core.contexts(tenant_id,id),
 CHECK((state='leased')=(lease_token IS NOT NULL AND lease_until IS NOT NULL))
);
ALTER TABLE voip.entry_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE voip.entry_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY voip_entry_jobs_owner ON voip.entry_jobs TO noduos_owner USING (true) WITH CHECK (true);
CREATE POLICY voip_entry_internal_owner ON voip.entries TO noduos_owner USING (true) WITH CHECK (true);
REVOKE ALL ON voip.entry_jobs FROM PUBLIC,noduos_app;

CREATE FUNCTION voip.enqueue_entry(p_entry uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,voip AS $$
DECLARE item voip.entries;
BEGIN
 IF core.current_context_info()->>'role' NOT IN ('owner','admin') OR NOT EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO item FROM voip.entries WHERE id=p_entry AND tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) FOR UPDATE;
 IF item.id IS NULL OR item.provisioning_state<>'pending' OR item.enabled THEN RAISE EXCEPTION 'Invalid entry' USING ERRCODE='22023'; END IF;
 INSERT INTO voip.entry_jobs(entry_id,tenant_id,context_id) VALUES(item.id,item.tenant_id,item.context_id) ON CONFLICT(entry_id) DO NOTHING;
END $$;

CREATE FUNCTION voip.nodevoice_next_entry() RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,voip AS $$
DECLARE item record;
BEGIN
 UPDATE voip.entries e SET provisioning_state='failed',enabled=false,version=version+1,updated_at=now()
 FROM voip.entry_jobs j WHERE j.entry_id=e.id AND j.state='leased' AND j.attempts>=3 AND j.lease_until<now() AND e.provisioning_state='provisioning';
 UPDATE voip.entry_jobs SET state='failed',lease_token=NULL,lease_until=NULL,updated_at=now()
 WHERE state='leased' AND attempts>=3 AND lease_until<now();
 WITH candidate AS (
  SELECT j.entry_id FROM voip.entry_jobs j JOIN voip.entries e ON e.id=j.entry_id
  WHERE e.provisioning_state IN ('pending','provisioning') AND j.attempts<3
    AND (j.state='pending' OR (j.state='leased' AND j.lease_until<now()))
  ORDER BY j.created_at FOR UPDATE OF j SKIP LOCKED LIMIT 1
 ), leased AS (
  UPDATE voip.entry_jobs j SET state='leased',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=now()+interval '90 seconds',updated_at=now()
  FROM candidate c WHERE c.entry_id=j.entry_id RETURNING j.*
 ) SELECT l.entry_id,l.lease_token,l.attempts,e.endpoint,e.kind INTO item FROM leased l JOIN voip.entries e ON e.id=l.entry_id;
 IF item.entry_id IS NULL THEN RETURN NULL; END IF;
 UPDATE voip.entries SET provisioning_state='provisioning',version=version+1,updated_at=now() WHERE id=item.entry_id;
 RETURN jsonb_build_object('entryId',item.entry_id,'leaseToken',item.lease_token,'attempt',item.attempts,'endpoint',item.endpoint,'kind',item.kind);
END $$;

CREATE FUNCTION voip.nodevoice_complete_entry(p_entry uuid,p_lease uuid,p_success boolean) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,voip AS $$
DECLARE item voip.entry_jobs;
BEGIN
 SELECT * INTO item FROM voip.entry_jobs WHERE entry_id=p_entry FOR UPDATE;
 IF item.entry_id IS NULL OR item.state<>'leased' OR item.lease_token IS DISTINCT FROM p_lease OR item.lease_until<now() THEN
  RAISE EXCEPTION 'Stale or invalid lease' USING ERRCODE='22023';
 END IF;
 UPDATE voip.entry_jobs SET state=CASE WHEN p_success THEN 'active' ELSE 'failed' END,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE entry_id=p_entry;
 UPDATE voip.entries SET provisioning_state=CASE WHEN p_success THEN 'active' ELSE 'failed' END,enabled=p_success,version=version+1,updated_at=now() WHERE id=p_entry;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES(item.tenant_id,item.context_id,NULL,CASE WHEN p_success THEN 'nodevoice.entry.activated' ELSE 'nodevoice.entry.failed' END,'VoipEntry',p_entry::text,gen_random_uuid(),'{}'::jsonb);
 RETURN jsonb_build_object('entryId',p_entry,'state',CASE WHEN p_success THEN 'active' ELSE 'failed' END);
END $$;
REVOKE ALL ON FUNCTION voip.enqueue_entry(uuid),voip.nodevoice_next_entry(),voip.nodevoice_complete_entry(uuid,uuid,boolean) FROM PUBLIC;
-- Global job processing remains unavailable to the shared application role.
GRANT EXECUTE ON FUNCTION voip.enqueue_entry(uuid) TO noduos_app;
