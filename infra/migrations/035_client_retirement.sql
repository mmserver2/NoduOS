SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- A device must never silently cascade away unconfirmed physical access.
ALTER TABLE ops.person_device_access DROP CONSTRAINT person_device_access_device_id_fkey;
ALTER TABLE ops.person_device_access ADD CONSTRAINT person_device_access_device_id_fkey
 FOREIGN KEY(device_id) REFERENCES ops.devices(id) ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS core.context_retirements (
 context_id uuid PRIMARY KEY, tenant_id uuid NOT NULL, parent_id uuid NOT NULL,
 stage text NOT NULL CHECK(stage IN ('revoking','devices','network','completed')),
 created_by uuid NOT NULL REFERENCES core.users(id), created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, network_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id),
 FOREIGN KEY(tenant_id,parent_id) REFERENCES core.contexts(tenant_id,id)
);
REVOKE ALL ON core.context_retirements FROM PUBLIC,noduos_app;
ALTER TABLE core.context_retirements ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION core.child_retirement_scope(p_child uuid,p_begin boolean,p_confirmation text,p_correlation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops,community AS $$
DECLARE info jsonb; child core.contexts; job core.context_retirements; counts jsonb; retired_grant community.access_authorizations;
BEGIN
 info:=core.current_context_info();
 IF NOT coalesce((info->>'canProvision')::boolean,false) THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO child FROM core.contexts WHERE id=p_child AND tenant_id=(info->>'tenantId')::uuid AND parent_id=(info->>'id')::uuid FOR NO KEY UPDATE;
 IF child.id IS NULL OR child.kind<>'organization' THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO job FROM core.context_retirements WHERE context_id=p_child;
 IF child.deleted_at IS NOT NULL AND job.stage IS DISTINCT FROM 'completed' THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 PERFORM set_config('app.context_id',p_child::text,true);
 counts:=jsonb_build_object('people',(SELECT count(*) FROM ops.people WHERE context_id=p_child),
  'spaces',(SELECT count(*) FROM ops.spaces WHERE context_id=p_child),
  'devices',(SELECT count(*) FROM ops.devices WHERE context_id=p_child),
  'tunnels',(SELECT count(*) FROM ops.network_tunnels WHERE context_id=p_child),
  'pendingFacials',(SELECT count(*) FROM ops.person_device_access WHERE context_id=p_child AND (desired_enabled OR sync_status<>'removed')),
  'pendingExternal',(SELECT count(*) FROM community.access_authorizations WHERE context_id=p_child AND (desired_state<>'revoked' OR observed_state<>'revoked')));
 IF p_begin THEN
  IF p_confirmation IS DISTINCT FROM child.name THEN RAISE EXCEPTION 'Confirmation required' USING ERRCODE='22023'; END IF;
  IF job.context_id IS NULL THEN
   INSERT INTO core.context_retirements(context_id,tenant_id,parent_id,stage,created_by,network_snapshot)
   VALUES(p_child,child.tenant_id,child.parent_id,'revoking',current_setting('app.user_id')::uuid,
    coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'interface_name',interface_name,'client_tunnel_address',client_tunnel_address,'remote_subnet',remote_subnet,'routing_mode',routing_mode,'virtual_subnet',virtual_subnet)) FROM ops.network_tunnels WHERE context_id=p_child),'[]'::jsonb)) RETURNING * INTO job;
   UPDATE core.contexts SET status='suspended' WHERE id=p_child;
   UPDATE core.user_sessions SET revoked_at=now() WHERE context_id=p_child AND revoked_at IS NULL;
   UPDATE community.access_points SET opening_enabled=false,status='inactive' WHERE context_id=p_child;
   UPDATE community.person_opening_permissions SET enabled=false,updated_at=now() WHERE context_id=p_child;
   UPDATE ops.portal_invitations SET revoked_at=now() WHERE context_id=p_child AND revoked_at IS NULL;
   UPDATE community.visits SET status='cancelled' WHERE context_id=p_child AND status IN ('invited','registered');
   UPDATE community.reservations SET status='cancelled' WHERE context_id=p_child AND status IN ('pending','confirmed');
   FOR retired_grant IN UPDATE community.access_authorizations SET desired_state='revoked',revision=revision+1,updated_at=now()
    WHERE context_id=p_child AND desired_state<>'revoked' RETURNING * LOOP
    UPDATE community.access_tasks SET state='superseded' WHERE authorization_id=retired_grant.id AND revision<retired_grant.revision AND state IN ('pending','failed');
    INSERT INTO community.access_tasks(id,tenant_id,context_id,authorization_id,revision,operation)
    VALUES(gen_random_uuid(),retired_grant.tenant_id,retired_grant.context_id,retired_grant.id,retired_grant.revision,'revoke') ON CONFLICT(authorization_id,revision) DO NOTHING;
   END LOOP;
   UPDATE ops.person_device_access SET desired_enabled=false,sync_status=CASE WHEN sync_status='removed' THEN 'removed' ELSE 'pending' END,updated_at=now() WHERE context_id=p_child;
   INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
   VALUES(child.tenant_id,child.parent_id,current_setting('app.user_id')::uuid,'context.retirement.started','Context',p_child::text,p_correlation,counts);
  END IF;
 END IF;
 PERFORM set_config('app.context_id',info->>'id',true);
 RETURN jsonb_build_object('contextId',child.id,'tenantId',child.tenant_id,'name',child.name,'stage',job.stage,'counts',counts,'historyPreserved',true,'networkSnapshot',coalesce(job.network_snapshot,'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION core.advance_child_retirement(p_child uuid,p_stage text,p_correlation uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops,community AS $$
DECLARE info jsonb; scope jsonb; previous text;
BEGIN
 info:=core.current_context_info();scope:=core.child_retirement_scope(p_child,false,NULL,p_correlation);
 SELECT stage INTO previous FROM core.context_retirements WHERE context_id=p_child FOR UPDATE;
 PERFORM set_config('app.context_id',p_child::text,true);
 IF p_stage='devices' AND previous='revoking' THEN
  IF EXISTS(SELECT 1 FROM ops.person_device_access WHERE context_id=p_child AND (desired_enabled OR sync_status<>'removed')) THEN RAISE EXCEPTION 'Revocation pending' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM community.access_authorizations WHERE context_id=p_child AND (desired_state<>'revoked' OR observed_state<>'revoked')) THEN RAISE EXCEPTION 'External revocation pending' USING ERRCODE='23514'; END IF;
  -- Keep historical attempts and points; sever device references only after revocation.
  UPDATE community.access_points SET device_id=NULL,camera_device_id=NULL WHERE context_id=p_child;
 ELSIF p_stage='network' AND previous='devices' THEN
  IF EXISTS(SELECT 1 FROM ops.devices WHERE context_id=p_child) THEN RAISE EXCEPTION 'Devices pending' USING ERRCODE='23514'; END IF;
 ELSIF p_stage='completed' AND previous='network' THEN
  IF EXISTS(SELECT 1 FROM ops.devices WHERE context_id=p_child) OR EXISTS(SELECT 1 FROM ops.network_tunnels WHERE context_id=p_child)
   OR EXISTS(SELECT 1 FROM ops.person_device_access WHERE context_id=p_child AND (desired_enabled OR sync_status<>'removed')) THEN RAISE EXCEPTION 'Resources pending' USING ERRCODE='23514'; END IF;
  UPDATE core.contexts SET status='suspended',deleted_at=now() WHERE id=p_child;
  UPDATE ops.people SET status='inactive',updated_at=now() WHERE context_id=p_child;
  UPDATE core.memberships SET status='suspended' WHERE context_id=p_child;
  UPDATE core.user_sessions SET revoked_at=now() WHERE context_id=p_child AND revoked_at IS NULL;
 ELSE RAISE EXCEPTION 'Invalid retirement transition' USING ERRCODE='22023'; END IF;
 UPDATE core.context_retirements SET stage=p_stage,updated_at=now(),completed_at=CASE WHEN p_stage='completed' THEN now() END WHERE context_id=p_child;
 PERFORM set_config('app.context_id',info->>'id',true);
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES((info->>'tenantId')::uuid,(info->>'id')::uuid,current_setting('app.user_id')::uuid,'context.retirement.'||p_stage,'Context',p_child::text,p_correlation,jsonb_build_object('historyPreserved',true));
END $$;

-- Reuse is explicit and restricted to a former owner of deleted children of
-- this same parent. Never change an existing account's password or identity.
CREATE OR REPLACE FUNCTION core.reprovision_child_with_manager(p_id uuid,p_name text,p_type text,p_primary text,p_secondary text,p_logo text,p_modules text[],p_manager_name text,p_manager_email text,p_correlation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; uid uuid; result jsonb;
BEGIN
 info:=core.current_context_info();
 IF NOT coalesce((info->>'canProvision')::boolean,false) THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT u.id INTO uid FROM core.users u WHERE u.email=p_manager_email AND u.status='active' FOR UPDATE;
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM core.memberships m JOIN core.contexts c ON c.id=m.context_id
   WHERE m.user_id=uid AND m.role='owner' AND c.tenant_id=(info->>'tenantId')::uuid AND c.parent_id=(info->>'id')::uuid AND c.deleted_at IS NOT NULL)
  OR EXISTS(SELECT 1 FROM core.memberships m JOIN core.contexts c ON c.id=m.context_id WHERE m.user_id=uid AND (c.deleted_at IS NULL OR c.tenant_id<>(info->>'tenantId')::uuid OR c.parent_id IS DISTINCT FROM (info->>'id')::uuid))
 THEN RAISE EXCEPTION 'Existing account not eligible' USING ERRCODE='42501'; END IF;
 result:=core.provision_child(p_id,p_name,p_type,p_primary,p_modules,p_correlation);
 UPDATE core.contexts SET brand_secondary_color=p_secondary,brand_logo_url=p_logo WHERE id=p_id;
 INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES(gen_random_uuid(),uid,(info->>'tenantId')::uuid,p_id,'owner');
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES((info->>'tenantId')::uuid,(info->>'id')::uuid,current_setting('app.user_id')::uuid,'context.manager.account.reused','Context',p_id::text,p_correlation,'{"passwordChanged":false}'::jsonb);
 RETURN result||jsonb_build_object('manager',jsonb_build_object('email',p_manager_email,'reused',true,'passwordChanged',false));
END $$;
REVOKE ALL ON FUNCTION core.child_retirement_scope(uuid,boolean,text,uuid),core.advance_child_retirement(uuid,text,uuid),core.reprovision_child_with_manager(uuid,text,text,text,text,text,text[],text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.child_retirement_scope(uuid,boolean,text,uuid),core.advance_child_retirement(uuid,text,uuid),core.reprovision_child_with_manager(uuid,text,text,text,text,text,text[],text,text,uuid) TO noduos_app;

CREATE OR REPLACE FUNCTION core.defer_child_retirement(p_child uuid,p_delay integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
BEGIN
 PERFORM core.child_retirement_scope(p_child,false,NULL,gen_random_uuid());
 IF p_delay NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'Invalid retry delay' USING ERRCODE='22023'; END IF;
 UPDATE core.context_retirements SET next_attempt_at=now()+make_interval(secs=>p_delay),updated_at=now() WHERE context_id=p_child AND stage<>'completed';
END $$;
CREATE OR REPLACE FUNCTION core.pending_child_retirements()
RETURNS TABLE(context_id uuid,tenant_id uuid,parent_id uuid,created_by uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
 SELECT j.context_id,j.tenant_id,j.parent_id,j.created_by FROM core.context_retirements j
 JOIN core.contexts c ON c.id=j.parent_id AND c.tenant_id=j.tenant_id AND c.status='active' AND c.deleted_at IS NULL
 JOIN core.tenants t ON t.id=j.tenant_id AND t.status='active'
 JOIN core.users u ON u.id=j.created_by AND u.status='active'
 JOIN core.memberships m ON m.context_id=j.parent_id AND m.tenant_id=j.tenant_id AND m.user_id=j.created_by AND m.status='active' AND m.role IN ('owner','admin')
 WHERE j.stage<>'completed' AND j.next_attempt_at<=now() ORDER BY j.next_attempt_at,j.updated_at LIMIT 1
$$;
REVOKE ALL ON FUNCTION core.defer_child_retirement(uuid,integer),core.pending_child_retirements() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.defer_child_retirement(uuid,integer),core.pending_child_retirements() TO noduos_app;
