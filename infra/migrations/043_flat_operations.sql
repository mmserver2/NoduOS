-- Additive flat operations. Existing units, accounts and stays are retained.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE core.memberships DROP CONSTRAINT memberships_role_check;
ALTER TABLE core.memberships ADD CONSTRAINT memberships_role_check
 CHECK(role IN ('owner','admin','operator','viewer','end_user','unit_manager','flat_staff'));

CREATE TABLE flat.agencies(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 2 AND 120), status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
 created_by uuid NOT NULL REFERENCES core.users(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,context_id,id), FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE TABLE flat.agency_users(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL, agency_id uuid NOT NULL,
 user_id uuid NOT NULL REFERENCES core.users(id), role text NOT NULL CHECK(role IN ('manager','staff')),
 work_area text CHECK(work_area IN ('cleaning','maintenance')),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
 created_by uuid NOT NULL REFERENCES core.users(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(agency_id,user_id), FOREIGN KEY(tenant_id,context_id,agency_id) REFERENCES flat.agencies(tenant_id,context_id,id)
);
CREATE TABLE flat.agency_assignments(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 unit_id uuid NOT NULL, agency_id uuid NOT NULL,
 valid_from timestamptz NOT NULL DEFAULT now(), valid_until timestamptz,
 created_by uuid NOT NULL REFERENCES core.users(id), created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(valid_until IS NULL OR valid_until>valid_from),
 FOREIGN KEY(tenant_id,context_id,unit_id) REFERENCES flat.units(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,agency_id) REFERENCES flat.agencies(tenant_id,context_id,id),
 EXCLUDE USING gist(unit_id WITH =,tstzrange(valid_from,coalesce(valid_until,'infinity'::timestamptz),'[)') WITH &&)
);
CREATE TABLE flat.invitations(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 agency_id uuid NOT NULL, email text NOT NULL, name text NOT NULL,
 role text NOT NULL CHECK(role IN ('manager','staff')),
 work_area text CHECK(work_area IN ('cleaning','maintenance')),
 token_hash text NOT NULL UNIQUE CHECK(length(token_hash)=64),
 expires_at timestamptz NOT NULL DEFAULT(now()+interval '24 hours'),
 consumed_at timestamptz, revoked_at timestamptz,
 created_by uuid NOT NULL REFERENCES core.users(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,context_id,agency_id) REFERENCES flat.agencies(tenant_id,context_id,id)
);
ALTER TABLE flat.units ADD COLUMN capacity integer NOT NULL DEFAULT 4 CHECK(capacity BETWEEN 1 AND 30);
ALTER TABLE flat.units ADD COLUMN rules text;
ALTER TABLE flat.stays ADD COLUMN agency_id uuid;
ALTER TABLE flat.stays ADD COLUMN actual_check_in timestamptz;
ALTER TABLE flat.stays ADD COLUMN actual_check_out timestamptz;
ALTER TABLE flat.stays ADD COLUMN checked_in_by uuid REFERENCES core.users(id);
ALTER TABLE flat.stays ADD COLUMN checked_out_by uuid REFERENCES core.users(id);
ALTER TABLE flat.stays ADD COLUMN version integer NOT NULL DEFAULT 1;
ALTER TABLE flat.stays DROP CONSTRAINT stays_status_check;
ALTER TABLE flat.stays ADD CONSTRAINT stays_status_check CHECK(status IN ('scheduled','checked_in','checked_out','cancelled','no_show'));
ALTER TABLE flat.stays ADD CONSTRAINT flat_stays_no_overlap EXCLUDE USING gist
 (unit_id WITH =,tstzrange(check_in,check_out,'[)') WITH &&)
 WHERE (status IN ('scheduled','checked_in'));
ALTER TABLE flat.stays ADD CONSTRAINT stays_agency_fk FOREIGN KEY(tenant_id,context_id,agency_id) REFERENCES flat.agencies(tenant_id,context_id,id);

CREATE TABLE flat.unit_operations(
 unit_id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 readiness text NOT NULL DEFAULT 'ready' CHECK(readiness IN ('ready','dirty','cleaning','inspection','blocked')),
 reason text, updated_by uuid REFERENCES core.users(id), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,context_id,unit_id) REFERENCES flat.units(tenant_id,context_id,id)
);
INSERT INTO flat.unit_operations(unit_id,tenant_id,context_id) SELECT id,tenant_id,context_id FROM flat.units;
CREATE FUNCTION flat.init_unit_operations() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,flat AS $$
BEGIN
 INSERT INTO flat.unit_operations(unit_id,tenant_id,context_id) VALUES(NEW.id,NEW.tenant_id,NEW.context_id);
 RETURN NEW;
END $$;
CREATE TRIGGER flat_unit_operations_created AFTER INSERT ON flat.units FOR EACH ROW EXECUTE FUNCTION flat.init_unit_operations();
CREATE TABLE flat.stay_guests(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL, stay_id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 2 AND 120), document text,
 verified_at timestamptz, verified_by uuid REFERENCES core.users(id),
 FOREIGN KEY(tenant_id,context_id,stay_id) REFERENCES flat.stays(tenant_id,context_id,id) ON DELETE CASCADE
);
CREATE TABLE flat.stay_events(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL, stay_id uuid NOT NULL,
 action text NOT NULL, reason text, actor_id uuid NOT NULL REFERENCES core.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,context_id,stay_id) REFERENCES flat.stays(tenant_id,context_id,id)
);
CREATE TABLE flat.tasks(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 unit_id uuid NOT NULL, agency_id uuid, stay_id uuid,
 kind text NOT NULL CHECK(kind IN ('cleaning','maintenance')),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 2 AND 160),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','done','verified','cancelled')),
 assigned_user_id uuid REFERENCES core.users(id), details text,
 created_by uuid NOT NULL REFERENCES core.users(id), updated_by uuid REFERENCES core.users(id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,context_id,unit_id) REFERENCES flat.units(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,agency_id) REFERENCES flat.agencies(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,stay_id) REFERENCES flat.stays(tenant_id,context_id,id)
);
CREATE TABLE flat.stay_finance(
 stay_id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL, agency_id uuid NOT NULL,
 gross_cents bigint NOT NULL DEFAULT 0 CHECK(gross_cents>=0), fee_cents bigint NOT NULL DEFAULT 0 CHECK(fee_cents>=0),
 expense_cents bigint NOT NULL DEFAULT 0 CHECK(expense_cents>=0),
 payout_expected_cents bigint NOT NULL DEFAULT 0 CHECK(payout_expected_cents>=0),
 payout_recorded_cents bigint NOT NULL DEFAULT 0 CHECK(payout_recorded_cents>=0),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reviewed','reconciled')),
 note text, updated_by uuid NOT NULL REFERENCES core.users(id), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,context_id,stay_id) REFERENCES flat.stays(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,agency_id) REFERENCES flat.agencies(tenant_id,context_id,id)
);
CREATE INDEX flat_assignments_agency_period ON flat.agency_assignments(tenant_id,context_id,agency_id,valid_from);
CREATE INDEX flat_tasks_queue ON flat.tasks(tenant_id,context_id,status,kind,created_at);
CREATE INDEX flat_stays_agency_period ON flat.stays(tenant_id,context_id,agency_id,check_in);

-- Adopt legacy users without replacing accounts or changing existing stays.
DO $backfill$ DECLARE item record; aid uuid; BEGIN
 FOR item IN SELECT u.id,u.tenant_id,u.context_id,u.code,u.created_by
   FROM flat.units u WHERE EXISTS(SELECT 1 FROM flat.unit_managers m WHERE m.unit_id=u.id AND m.status='active') LOOP
  aid:=gen_random_uuid();
  INSERT INTO flat.agencies(id,tenant_id,context_id,name,created_by)
   VALUES(aid,item.tenant_id,item.context_id,'Legado · '||item.code,item.created_by);
  INSERT INTO flat.agency_assignments(id,tenant_id,context_id,unit_id,agency_id,created_by)
   VALUES(gen_random_uuid(),item.tenant_id,item.context_id,item.id,aid,item.created_by);
  INSERT INTO flat.agency_users(id,tenant_id,context_id,agency_id,user_id,role,created_by)
   SELECT gen_random_uuid(),m.tenant_id,m.context_id,aid,m.user_id,'manager',m.created_by
   FROM flat.unit_managers m WHERE m.unit_id=item.id AND m.status='active';
  UPDATE flat.stays SET agency_id=aid WHERE unit_id=item.id AND agency_id IS NULL;
 END LOOP;
END $backfill$;

-- SECURITY DEFINER checks use the actor identity set by withTenant. Agency membership
-- cannot be forged by a tenant query and suspended memberships lose access.
CREATE FUNCTION flat.actor_role() RETURNS text LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog,core AS $$
 SELECT role FROM core.memberships WHERE user_id=current_setting('app.user_id',true)::uuid
 AND tenant_id=current_setting('app.tenant_id',true)::uuid AND context_id=current_setting('app.context_id',true)::uuid
 AND status='active' LIMIT 1
$$;
CREATE FUNCTION flat.can_agency(p_agency uuid,p_manager_only boolean DEFAULT false) RETURNS boolean
 LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog,flat,core AS $$
 SELECT coalesce(flat.actor_role() IN ('owner','admin') OR EXISTS(
  SELECT 1 FROM flat.agency_users a JOIN flat.agencies g ON g.id=a.agency_id
  WHERE a.agency_id=p_agency AND a.user_id=current_setting('app.user_id',true)::uuid
  AND a.tenant_id=current_setting('app.tenant_id',true)::uuid AND a.context_id=current_setting('app.context_id',true)::uuid
  AND a.status='active' AND g.status='active' AND (NOT p_manager_only OR a.role='manager')
 ),false)
$$;
CREATE FUNCTION flat.can_unit(p_unit uuid,p_manager_only boolean DEFAULT false) RETURNS boolean
 LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog,flat AS $$
 SELECT coalesce(flat.actor_role() IN ('owner','admin','operator') OR EXISTS(
  SELECT 1 FROM flat.agency_assignments a WHERE a.unit_id=p_unit
  AND a.tenant_id=current_setting('app.tenant_id',true)::uuid AND a.context_id=current_setting('app.context_id',true)::uuid
  AND (a.valid_until IS NULL OR a.valid_until>now())
  AND flat.can_agency(a.agency_id,p_manager_only)
 ),false)
$$;
REVOKE ALL ON FUNCTION flat.actor_role(),flat.can_agency(uuid,boolean),flat.can_unit(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION flat.actor_role(),flat.can_agency(uuid,boolean),flat.can_unit(uuid,boolean) TO noduos_app;

-- The agency roster is read through trusted functions; its owner bypasses RLS
-- to evaluate can_agency without a recursive policy.
DO $policies$ DECLARE target regclass; BEGIN
 FOREACH target IN ARRAY ARRAY['flat.agencies'::regclass,'flat.agency_users'::regclass,'flat.agency_assignments'::regclass,
  'flat.invitations'::regclass,'flat.unit_operations'::regclass,'flat.stay_guests'::regclass,'flat.stay_events'::regclass,
  'flat.tasks'::regclass,'flat.stay_finance'::regclass] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',target);
 END LOOP;
END $policies$;
CREATE POLICY agency_read ON flat.agencies FOR SELECT USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin','operator') OR flat.can_agency(id)));
CREATE POLICY agency_write ON flat.agencies FOR ALL USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.actor_role() IN ('owner','admin')) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.actor_role() IN ('owner','admin'));
CREATE POLICY roster_read ON flat.agency_users FOR SELECT USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin') OR user_id::text=current_setting('app.user_id',true) OR flat.can_agency(agency_id,true)));
CREATE POLICY roster_write ON flat.agency_users FOR ALL USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.actor_role() IN ('owner','admin')) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.actor_role() IN ('owner','admin'));
CREATE POLICY assignment_read ON flat.agency_assignments FOR SELECT USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin','operator') OR flat.can_agency(agency_id)));
CREATE POLICY assignment_write ON flat.agency_assignments FOR ALL USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.actor_role() IN ('owner','admin')) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.actor_role() IN ('owner','admin'));
CREATE POLICY invite_scope ON flat.invitations FOR ALL USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.can_agency(agency_id,true)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.can_agency(agency_id,true));
CREATE POLICY operations_scope ON flat.unit_operations FOR ALL USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.can_unit(unit_id)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.can_unit(unit_id));
CREATE POLICY guest_scope ON flat.stay_guests FOR ALL USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin','operator') OR EXISTS(SELECT 1 FROM flat.stays s WHERE s.id=stay_id AND flat.can_agency(s.agency_id,true)))) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin','operator') OR EXISTS(SELECT 1 FROM flat.stays s WHERE s.id=stay_id AND flat.can_agency(s.agency_id,true))));
CREATE POLICY event_scope ON flat.stay_events FOR SELECT USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin','operator') OR EXISTS(SELECT 1 FROM flat.stays s WHERE s.id=stay_id AND flat.can_agency(s.agency_id,true))));
CREATE POLICY event_write ON flat.stay_events FOR INSERT WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin','operator') OR EXISTS(SELECT 1 FROM flat.stays s WHERE s.id=stay_id AND flat.can_agency(s.agency_id,true))));
CREATE POLICY task_scope ON flat.tasks FOR ALL USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin','operator') OR (flat.actor_role()='unit_manager' AND flat.can_agency(agency_id,true)) OR (flat.actor_role()='flat_staff' AND assigned_user_id::text=current_setting('app.user_id',true) AND flat.can_agency(agency_id)))) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin','operator') OR (flat.actor_role()='unit_manager' AND flat.can_agency(agency_id,true)) OR (flat.actor_role()='flat_staff' AND assigned_user_id::text=current_setting('app.user_id',true) AND flat.can_agency(agency_id))));
CREATE POLICY finance_scope ON flat.stay_finance FOR ALL USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.can_agency(agency_id,true)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.can_agency(agency_id,true));
REVOKE ALL ON flat.invitations FROM PUBLIC,noduos_app;
GRANT SELECT,INSERT,UPDATE ON flat.agencies,flat.agency_users,flat.agency_assignments,flat.unit_operations,flat.stay_guests,flat.stay_events,flat.tasks,flat.stay_finance TO noduos_app;
GRANT UPDATE(capacity,rules) ON flat.units TO noduos_app;

-- Existing unit/stay reads now respect agency scope at the database boundary.
DROP POLICY scope ON flat.units;
CREATE POLICY flat_unit_read ON flat.units FOR SELECT USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.can_unit(id) OR (flat.actor_role()='unit_manager' AND EXISTS(SELECT 1 FROM flat.stays s WHERE s.unit_id=id AND flat.can_agency(s.agency_id,true)))));
CREATE POLICY flat_unit_write ON flat.units FOR ALL USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.actor_role() IN ('owner','admin')) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND flat.actor_role() IN ('owner','admin'));
DROP POLICY scope ON flat.stays;
CREATE POLICY flat_stay_read ON flat.stays FOR SELECT USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin','operator') OR flat.can_agency(agency_id,true)));
CREATE POLICY flat_stay_write ON flat.stays FOR ALL USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin','operator') OR flat.can_agency(agency_id,true))) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true) AND (flat.actor_role() IN ('owner','admin','operator') OR flat.can_agency(agency_id,true)));

CREATE FUNCTION flat.issue_invitation(p_agency uuid,p_name text,p_email text,p_role text,p_area text,p_hash text,p_correlation uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,flat,core AS $$
DECLARE invitation_id uuid:=gen_random_uuid(); actor uuid:=current_setting('app.user_id')::uuid;
 tenant uuid:=current_setting('app.tenant_id')::uuid; context uuid:=current_setting('app.context_id')::uuid;
BEGIN
 IF NOT flat.can_agency(p_agency,true) OR NOT EXISTS(SELECT 1 FROM flat.agencies WHERE id=p_agency AND tenant_id=tenant AND context_id=context AND status='active') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 IF length(btrim(p_name)) NOT BETWEEN 2 AND 120 OR p_email<>lower(p_email) OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR length(p_email)>254
 OR p_role NOT IN ('manager','staff') OR (p_role='staff' AND p_area NOT IN ('cleaning','maintenance')) OR (p_role='manager' AND p_area IS NOT NULL)
 OR length(p_hash)<>64 THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='22023'; END IF;
 UPDATE flat.invitations SET revoked_at=now() WHERE agency_id=p_agency AND email=p_email AND consumed_at IS NULL AND revoked_at IS NULL;
 INSERT INTO flat.invitations(id,tenant_id,context_id,agency_id,email,name,role,work_area,token_hash,created_by)
 VALUES(invitation_id,tenant,context,p_agency,p_email,btrim(p_name),p_role,p_area,p_hash,actor);
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id)
 VALUES(tenant,context,actor,'flat.invitation.issued','FlatAgency',p_agency::text,p_correlation);
 RETURN jsonb_build_object('id',invitation_id,'expiresAt',now()+interval '24 hours');
END $$;
CREATE FUNCTION flat.invitation_email(p_hash text) RETURNS text LANGUAGE sql SECURITY DEFINER STABLE
 SET search_path=pg_catalog,flat AS $$
 SELECT i.email FROM flat.invitations i JOIN flat.agencies a ON a.id=i.agency_id
 WHERE i.token_hash=p_hash AND i.expires_at>now() AND i.consumed_at IS NULL AND i.revoked_at IS NULL AND a.status='active'
$$;
CREATE FUNCTION flat.accept_invitation(p_hash text,p_expected_user uuid,p_expected_password text,p_salt text,p_password text,p_params jsonb,p_correlation uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,flat,core AS $$
DECLARE inv flat.invitations; existing core.users; existing_membership_role text; target_role text;
BEGIN
 SELECT * INTO inv FROM flat.invitations WHERE token_hash=p_hash FOR UPDATE;
 IF inv.id IS NULL OR inv.expires_at<=now() OR inv.consumed_at IS NOT NULL OR inv.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='22023'; END IF;
 PERFORM set_config('app.tenant_id',inv.tenant_id::text,true);
 PERFORM set_config('app.context_id',inv.context_id::text,true);
 PERFORM set_config('app.user_id',inv.created_by::text,true);
 IF NOT flat.can_agency(inv.agency_id,true) OR NOT EXISTS(SELECT 1 FROM flat.agencies WHERE id=inv.agency_id AND status='active')
 OR NOT EXISTS(SELECT 1 FROM core.contexts WHERE id=inv.context_id AND status='active') THEN RAISE EXCEPTION 'Invitation no longer authorized' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(inv.email,41));
 SELECT * INTO existing FROM core.users WHERE email=inv.email FOR UPDATE;
 IF existing.id IS NULL THEN
  IF p_expected_user IS NOT NULL OR p_salt IS NULL OR p_password IS NULL OR p_params IS NULL THEN RAISE EXCEPTION 'Account changed' USING ERRCODE='42501'; END IF;
  INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params,initial_password_required)
  VALUES(gen_random_uuid(),inv.email,inv.name,p_salt,p_password,p_params,false) RETURNING * INTO existing;
 ELSIF existing.status<>'active' OR p_expected_user IS DISTINCT FROM existing.id OR p_expected_password IS DISTINCT FROM existing.password_hash THEN
  RAISE EXCEPTION 'Account verification required' USING ERRCODE='42501';
 END IF;
 target_role:=CASE WHEN inv.role='manager' THEN 'unit_manager' ELSE 'flat_staff' END;
 SELECT role INTO existing_membership_role FROM core.memberships WHERE user_id=existing.id AND context_id=inv.context_id FOR UPDATE;
 IF existing_membership_role IS NOT NULL AND existing_membership_role<>target_role THEN RAISE EXCEPTION 'Membership conflict' USING ERRCODE='42501'; END IF;
 INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role)
 VALUES(gen_random_uuid(),existing.id,inv.tenant_id,inv.context_id,target_role)
 ON CONFLICT(user_id,context_id) DO UPDATE SET status='active' WHERE core.memberships.role=excluded.role;
 IF EXISTS(SELECT 1 FROM flat.agency_users WHERE agency_id=inv.agency_id AND user_id=existing.id AND status='active') THEN RAISE EXCEPTION 'Already linked' USING ERRCODE='23505'; END IF;
 INSERT INTO flat.agency_users(id,tenant_id,context_id,agency_id,user_id,role,work_area,created_by)
 VALUES(gen_random_uuid(),inv.tenant_id,inv.context_id,inv.agency_id,existing.id,inv.role,inv.work_area,inv.created_by)
 ON CONFLICT(agency_id,user_id) DO UPDATE SET status='active',role=excluded.role,work_area=excluded.work_area;
 UPDATE flat.invitations SET consumed_at=now() WHERE id=inv.id;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id)
 VALUES(inv.tenant_id,inv.context_id,existing.id,'flat.invitation.accepted','FlatAgency',inv.agency_id::text,p_correlation);
 RETURN jsonb_build_object('activated',true);
END $$;
CREATE FUNCTION flat.revoke_invitation(p_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,flat AS $$
DECLARE inv flat.invitations;
BEGIN
 SELECT * INTO inv FROM flat.invitations WHERE id=p_id AND tenant_id::text=current_setting('app.tenant_id')
 AND context_id::text=current_setting('app.context_id') FOR UPDATE;
 IF inv.id IS NULL OR NOT flat.can_agency(inv.agency_id,true) THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 UPDATE flat.invitations SET revoked_at=now() WHERE id=p_id AND consumed_at IS NULL AND revoked_at IS NULL;
 RETURN found;
END $$;
REVOKE ALL ON FUNCTION flat.issue_invitation(uuid,text,text,text,text,text,uuid),flat.invitation_email(text),flat.accept_invitation(text,uuid,text,text,text,jsonb,uuid),flat.revoke_invitation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION flat.issue_invitation(uuid,text,text,text,text,text,uuid),flat.invitation_email(text),flat.accept_invitation(text,uuid,text,text,text,jsonb,uuid),flat.revoke_invitation(uuid) TO noduos_app;

CREATE FUNCTION flat.list_team(p_agencies uuid[]) RETURNS TABLE(agency_id uuid,user_id uuid,role text,work_area text,status text,name text,email text)
 LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,flat,core AS $$
BEGIN
 IF flat.actor_role() NOT IN ('owner','admin','unit_manager') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT a.agency_id,a.user_id,a.role,a.work_area,a.status,u.name,u.email
 FROM flat.agency_users a JOIN core.users u ON u.id=a.user_id
 WHERE a.tenant_id::text=current_setting('app.tenant_id') AND a.context_id::text=current_setting('app.context_id')
 AND a.agency_id=ANY(p_agencies) AND flat.can_agency(a.agency_id,true) ORDER BY u.name;
END $$;
CREATE FUNCTION flat.list_invitations(p_agencies uuid[]) RETURNS TABLE(id uuid,agency_id uuid,name text,email text,role text,work_area text,expires_at timestamptz,consumed_at timestamptz,revoked_at timestamptz)
 LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,flat AS $$
BEGIN
 IF flat.actor_role() NOT IN ('owner','admin','unit_manager') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT i.id,i.agency_id,i.name,i.email,i.role,i.work_area,i.expires_at,i.consumed_at,i.revoked_at
 FROM flat.invitations i WHERE i.tenant_id::text=current_setting('app.tenant_id') AND i.context_id::text=current_setting('app.context_id')
 AND i.agency_id=ANY(p_agencies) AND flat.can_agency(i.agency_id,true) AND i.created_at>now()-interval '30 days'
 ORDER BY i.created_at DESC;
END $$;
CREATE FUNCTION flat.suspend_member(p_agency uuid,p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,flat,core AS $$
DECLARE target flat.agency_users; actor uuid:=current_setting('app.user_id')::uuid;
BEGIN
 SELECT * INTO target FROM flat.agency_users WHERE agency_id=p_agency AND user_id=p_user
 AND tenant_id::text=current_setting('app.tenant_id') AND context_id::text=current_setting('app.context_id') FOR UPDATE;
 IF target.id IS NULL OR actor=p_user OR NOT flat.can_agency(p_agency,true)
 OR (flat.actor_role()='unit_manager' AND target.role<>'staff') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 UPDATE flat.agency_users SET status='suspended' WHERE id=target.id;
 IF NOT EXISTS(SELECT 1 FROM flat.agency_users WHERE user_id=p_user AND context_id=target.context_id AND status='active') THEN
  UPDATE core.memberships SET status='suspended' WHERE user_id=p_user AND context_id=target.context_id AND role IN ('unit_manager','flat_staff');
  UPDATE core.user_sessions SET revoked_at=now() WHERE user_id=p_user AND context_id=target.context_id AND revoked_at IS NULL;
 END IF;
END $$;
REVOKE ALL ON FUNCTION flat.list_team(uuid[]),flat.list_invitations(uuid[]),flat.suspend_member(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION flat.list_team(uuid[]),flat.list_invitations(uuid[]),flat.suspend_member(uuid,uuid) TO noduos_app;
