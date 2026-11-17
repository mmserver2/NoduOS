\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA IF NOT EXISTS voip AUTHORIZATION noduos_owner;
SET LOCAL ROLE noduos_owner;
GRANT USAGE ON SCHEMA voip TO noduos_app;

-- These are registration requests, never a claim that a PBX endpoint exists.
CREATE TABLE voip.extension_requests (
 id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 unit_id uuid NOT NULL REFERENCES ops.spaces(id),
 person_id uuid NOT NULL REFERENCES ops.people(id),
 display_name text NOT NULL CHECK(char_length(display_name) BETWEEN 2 AND 120),
 dial_code text NOT NULL CHECK(dial_code ~ '^[0-9]{1,6}$'),
 mobile text NOT NULL CHECK(mobile ~ '^[0-9]{10,11}$'),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','cancelled')),
 created_by uuid NOT NULL REFERENCES core.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE UNIQUE INDEX voip_request_active_dial ON voip.extension_requests(tenant_id,context_id,dial_code) WHERE status='pending';
CREATE UNIQUE INDEX voip_request_active_person ON voip.extension_requests(tenant_id,context_id,unit_id,person_id) WHERE status='pending';
ALTER TABLE voip.extension_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE voip.extension_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY voip_request_read ON voip.extension_requests FOR SELECT
 USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)
 AND core.current_context_info()->>'role' IN ('owner','admin','operator','viewer')
 AND EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip'));
CREATE POLICY voip_request_insert ON voip.extension_requests FOR INSERT
 WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)
 AND created_by::text=current_setting('app.user_id',true)
 AND core.current_context_info()->>'role' IN ('owner','admin')
 AND EXISTS(SELECT 1 FROM ops.people p JOIN ops.spaces s ON s.id=p.unit_id AND s.tenant_id=p.tenant_id AND s.context_id=p.context_id WHERE p.id=extension_requests.person_id AND p.unit_id=extension_requests.unit_id AND p.tenant_id=extension_requests.tenant_id AND p.context_id=extension_requests.context_id AND p.status='active' AND s.status='active')
 AND EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip'));
CREATE POLICY voip_request_update ON voip.extension_requests FOR UPDATE
 USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)
 AND core.current_context_info()->>'role' IN ('owner','admin')
 AND EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip'))
 WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)
 AND core.current_context_info()->>'role' IN ('owner','admin')
 AND EXISTS(SELECT 1 FROM ops.people p JOIN ops.spaces s ON s.id=p.unit_id AND s.tenant_id=p.tenant_id AND s.context_id=p.context_id WHERE p.id=extension_requests.person_id AND p.unit_id=extension_requests.unit_id AND p.tenant_id=extension_requests.tenant_id AND p.context_id=extension_requests.context_id AND p.status='active' AND s.status='active')
 AND EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip'));
GRANT SELECT,INSERT,UPDATE ON voip.extension_requests TO noduos_app;

-- Only a direct parent may grant/revoke this commercial module. Reading and
-- revocation remain possible after the parent's own entitlement is suspended.
CREATE FUNCTION voip.child_license(p_child uuid,p_enabled boolean,p_revision integer,p_correlation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,voip AS $$
DECLARE info jsonb; child core.contexts; licensed boolean; record core.module_entitlements; revision integer;
BEGIN
 info:=core.current_context_info();
 IF info->>'role' NOT IN ('owner','admin') OR info->>'kind' NOT IN ('master','partner') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501';END IF;
 SELECT * INTO child FROM core.contexts WHERE id=p_child AND tenant_id::text=current_setting('app.tenant_id') AND parent_id=(info->>'id')::uuid AND status='active' AND deleted_at IS NULL FOR UPDATE;
 IF child.id IS NULL THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501';END IF;
 SELECT EXISTS(SELECT 1 FROM core.effective_modules() WHERE module_id='condo.voip') INTO licensed;
 SELECT * INTO record FROM core.module_entitlements WHERE tenant_id=child.tenant_id AND context_id=child.id AND module_id='condo.voip' FOR UPDATE;
 revision:=coalesce((record.configuration->>'voipRevision')::integer,0);
 IF p_enabled IS NOT NULL THEN
  IF p_enabled AND NOT licensed THEN RAISE EXCEPTION 'Module outside parent license' USING ERRCODE='42501';END IF;
  IF p_revision IS NULL OR p_revision<>revision THEN RAISE EXCEPTION 'Version changed' USING ERRCODE='40001';END IF;
  INSERT INTO core.module_entitlements(tenant_id,context_id,module_id,enabled,configuration)
  VALUES(child.tenant_id,child.id,'condo.voip',p_enabled,jsonb_build_object('voipRevision',revision+1))
  ON CONFLICT(tenant_id,context_id,module_id) DO UPDATE SET enabled=EXCLUDED.enabled,configuration=core.module_entitlements.configuration||EXCLUDED.configuration,updated_at=now();
  INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
  VALUES(child.tenant_id,(info->>'id')::uuid,current_setting('app.user_id')::uuid,'voip.license.changed','Context',child.id::text,p_correlation,jsonb_build_object('moduleId','condo.voip','enabled',p_enabled));
  revision:=revision+1;
 END IF;
 RETURN jsonb_build_object('childId',child.id,'enabled',coalesce(p_enabled,record.enabled,false),'effective',coalesce(p_enabled,record.enabled,false) AND licensed,'parentLicensed',licensed,'revision',revision);
END $$;
REVOKE ALL ON FUNCTION voip.child_license(uuid,boolean,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION voip.child_license(uuid,boolean,integer,uuid) TO noduos_app;
COMMIT;
