-- Community foundation: scoped locations, roles, resident permissions,
-- reservations and visitor invitations. This migration creates durable intent
-- only; it does not activate equipment or issue physical credentials.
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA IF NOT EXISTS community AUTHORIZATION noduos_owner;
CREATE UNIQUE INDEX IF NOT EXISTS people_context_identity_idx ON ops.people(tenant_id,context_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS devices_context_identity_idx ON ops.devices(tenant_id,context_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS spaces_context_identity_idx ON ops.spaces(tenant_id,context_id,id);

CREATE TABLE community.locations (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 parent_id uuid,
 kind text NOT NULL CHECK(kind IN ('building','unit','room','shared_area','parking','other')),
 capacity integer CHECK(capacity IS NULL OR capacity BETWEEN 1 AND 100000),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id),
 FOREIGN KEY(tenant_id,context_id,id) REFERENCES ops.spaces(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,parent_id) REFERENCES community.locations(tenant_id,context_id,id),
 CHECK(parent_id IS NULL OR parent_id<>id)
);
CREATE FUNCTION community.check_location_tree() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,community AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.tenant_id<>OLD.tenant_id OR NEW.context_id<>OLD.context_id) THEN
  RAISE EXCEPTION 'Location cannot change context' USING ERRCODE='23514';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.context_id::text,740161));
 IF NEW.parent_id IS NOT NULL AND EXISTS(
  WITH RECURSIVE ancestry(id,parent_id) AS (
   SELECT id,parent_id FROM community.locations WHERE tenant_id=NEW.tenant_id AND context_id=NEW.context_id AND id=NEW.parent_id
   UNION SELECT l.id,l.parent_id FROM community.locations l JOIN ancestry a ON l.id=a.parent_id
    WHERE l.tenant_id=NEW.tenant_id AND l.context_id=NEW.context_id
  ) SELECT 1 FROM ancestry WHERE id=NEW.id
 ) THEN RAISE EXCEPTION 'Cyclic location hierarchy' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION community.check_location_tree() FROM PUBLIC;
CREATE TRIGGER location_tree BEFORE INSERT OR UPDATE OF parent_id,tenant_id,context_id ON community.locations
 FOR EACH ROW EXECUTE FUNCTION community.check_location_tree();
-- Existing spaces keep their identifiers and names; classification remains
-- 'other' until a manager explicitly configures it. Scope comes exclusively
-- from the transaction context, never a caller-supplied tenant identifier.
CREATE FUNCTION community.attach_existing_spaces() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,community,ops AS $$
DECLARE affected integer;
BEGIN
 IF coalesce(current_setting('app.tenant_id',true),'')='' OR coalesce(current_setting('app.context_id',true),'')='' THEN
  RAISE EXCEPTION 'Context required' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(current_setting('app.context_id',true),740162));
 INSERT INTO community.locations(id,tenant_id,context_id,kind)
 SELECT id,tenant_id,context_id,'other' FROM ops.spaces
 WHERE tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)
 ON CONFLICT(id) DO NOTHING;
 GET DIAGNOSTICS affected=ROW_COUNT;
 RETURN affected;
END $$;
REVOKE ALL ON FUNCTION community.attach_existing_spaces() FROM PUBLIC;
CREATE TABLE community.roles (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 80),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
 UNIQUE(tenant_id,context_id,id), UNIQUE(context_id,name),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE TABLE community.assignments (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 person_id uuid NOT NULL, role_id uuid NOT NULL, location_id uuid NOT NULL,
 can_invite boolean NOT NULL DEFAULT false, valid_from timestamptz NOT NULL,
 valid_until timestamptz, status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
 CHECK(valid_from=date_trunc('milliseconds',valid_from)), CHECK(valid_until IS NULL OR valid_until=date_trunc('milliseconds',valid_until)),
 CHECK(valid_until IS NULL OR valid_until>valid_from), UNIQUE(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,person_id) REFERENCES ops.people(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,role_id) REFERENCES community.roles(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,location_id) REFERENCES community.locations(tenant_id,context_id,id)
);
CREATE TABLE community.access_points (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120), device_id uuid,
 status text NOT NULL DEFAULT 'inactive' CHECK(status IN ('active','inactive')),
 UNIQUE(tenant_id,context_id,id), FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id),
 FOREIGN KEY(tenant_id,context_id,device_id) REFERENCES ops.devices(tenant_id,context_id,id)
);
CREATE TABLE community.location_access_points (
 tenant_id uuid NOT NULL, context_id uuid NOT NULL, location_id uuid NOT NULL, access_point_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,context_id,location_id,access_point_id),
 FOREIGN KEY(tenant_id,context_id,location_id) REFERENCES community.locations(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,access_point_id) REFERENCES community.access_points(tenant_id,context_id,id)
);
CREATE TABLE community.policies (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL, role_id uuid NOT NULL,
 location_id uuid, access_point_id uuid, binding_location_id uuid,
 action text NOT NULL CHECK(action IN ('enter','remote_open','invite','reserve')),
 effect text NOT NULL CHECK(effect IN ('allow','deny')),
 valid_from timestamptz, valid_until timestamptz,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
 CHECK((location_id IS NOT NULL)::integer+(access_point_id IS NOT NULL)::integer=1),
 CHECK((action IN ('enter','remote_open') AND access_point_id IS NOT NULL) OR (action IN ('invite','reserve') AND location_id IS NOT NULL)),
 CHECK(valid_from IS NULL OR valid_from=date_trunc('milliseconds',valid_from)),
 CHECK(valid_until IS NULL OR valid_until=date_trunc('milliseconds',valid_until)),
 CHECK(valid_until IS NULL OR valid_from IS NULL OR valid_until>valid_from),
 FOREIGN KEY(tenant_id,context_id,role_id) REFERENCES community.roles(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,location_id) REFERENCES community.locations(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,binding_location_id) REFERENCES community.locations(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,access_point_id) REFERENCES community.access_points(tenant_id,context_id,id)
);
CREATE TABLE community.reservations (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 location_id uuid NOT NULL, person_id uuid NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 people_count integer NOT NULL CHECK(people_count BETWEEN 1 AND 100000),
 status text NOT NULL CHECK(status IN ('pending','confirmed','cancelled','expired')),
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(ends_at>starts_at),
 CHECK(starts_at=date_trunc('milliseconds',starts_at)), CHECK(ends_at=date_trunc('milliseconds',ends_at)),
 UNIQUE(tenant_id,context_id,id), FOREIGN KEY(tenant_id,context_id,location_id) REFERENCES community.locations(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,person_id) REFERENCES ops.people(tenant_id,context_id,id),
 EXCLUDE USING gist(context_id WITH =,location_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE(status IN ('pending','confirmed'))
);
CREATE FUNCTION community.check_reservation_capacity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,community AS $$
DECLARE location_capacity integer; location_status text;
BEGIN
 IF NEW.status NOT IN ('pending','confirmed') THEN RETURN NEW; END IF;
 SELECT l.capacity,s.status INTO location_capacity,location_status FROM community.locations l
  JOIN ops.spaces s ON s.tenant_id=l.tenant_id AND s.context_id=l.context_id AND s.id=l.id
  WHERE l.tenant_id=NEW.tenant_id AND l.context_id=NEW.context_id AND l.id=NEW.location_id FOR SHARE OF l,s;
 IF NOT FOUND OR location_status<>'active' OR (location_capacity IS NOT NULL AND NEW.people_count>location_capacity) THEN
  RAISE EXCEPTION 'Location unavailable or capacity exceeded' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION community.check_reservation_capacity() FROM PUBLIC;
CREATE TRIGGER reservation_capacity BEFORE INSERT OR UPDATE OF location_id,people_count,status,tenant_id,context_id
 ON community.reservations FOR EACH ROW EXECUTE FUNCTION community.check_reservation_capacity();
CREATE FUNCTION community.check_location_capacity_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,community AS $$
BEGIN
 IF NEW.capacity IS NOT NULL AND EXISTS(
  SELECT 1 FROM community.reservations r WHERE r.tenant_id=NEW.tenant_id AND r.context_id=NEW.context_id
   AND r.location_id=NEW.id AND r.status IN ('pending','confirmed') AND r.ends_at>now() AND r.people_count>NEW.capacity
 ) THEN RAISE EXCEPTION 'Capacity conflicts with an existing reservation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION community.check_location_capacity_change() FROM PUBLIC;
CREATE TRIGGER location_capacity_change BEFORE UPDATE OF capacity ON community.locations
 FOR EACH ROW EXECUTE FUNCTION community.check_location_capacity_change();
CREATE TABLE community.visits (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 location_id uuid NOT NULL, responsible_person_id uuid NOT NULL, visitor_person_id uuid,
 visitor_name text NOT NULL CHECK(length(btrim(visitor_name)) BETWEEN 1 AND 120),
 token_hash text NOT NULL UNIQUE CHECK(length(token_hash)=64), token_expires_at timestamptz NOT NULL,
 token_consumed_at timestamptz, registration_request_hash text CHECK(registration_request_hash IS NULL OR registration_request_hash ~ '^[0-9a-f]{64}$'), starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 status text NOT NULL CHECK(status IN ('invited','registered','cancelled','expired')),
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(ends_at>starts_at),
 CHECK(starts_at=date_trunc('milliseconds',starts_at)), CHECK(ends_at=date_trunc('milliseconds',ends_at)),
 CHECK(token_expires_at=date_trunc('milliseconds',token_expires_at)),
 UNIQUE(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,location_id) REFERENCES community.locations(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,responsible_person_id) REFERENCES ops.people(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,visitor_person_id) REFERENCES ops.people(tenant_id,context_id,id),
 CHECK(status<>'registered' OR (visitor_person_id IS NOT NULL AND token_consumed_at IS NOT NULL AND registration_request_hash IS NOT NULL))
);
-- The unscoped lookup contains only opaque token hashes and scope identifiers.
-- The application receives EXECUTE, not table access, in the eventual migration.
CREATE TABLE core.visit_invitation_registry (
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 tenant_id uuid NOT NULL, context_id uuid NOT NULL, visit_id uuid NOT NULL,
 FOREIGN KEY(tenant_id,context_id,visit_id) REFERENCES community.visits(tenant_id,context_id,id) ON DELETE CASCADE
);
REVOKE ALL ON core.visit_invitation_registry FROM PUBLIC,noduos_app;
CREATE FUNCTION core.register_visit_invitation(p_hash text,p_visit uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,core,community AS $$
BEGIN
 IF p_hash !~ '^[0-9a-f]{64}$' OR NOT EXISTS(SELECT 1 FROM community.visits WHERE id=p_visit AND token_hash=p_hash
  AND tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) THEN
  RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501';
 END IF;
 INSERT INTO core.visit_invitation_registry(token_hash,tenant_id,context_id,visit_id)
 SELECT token_hash,tenant_id,context_id,id FROM community.visits WHERE id=p_visit AND token_hash=p_hash
  AND tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true);
END $$;
CREATE FUNCTION core.visit_invitation_scope(p_hash text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER
 SET search_path=pg_catalog,core AS $$
 SELECT jsonb_build_object('tenantId',v.tenant_id,'contextId',v.context_id,'visitId',v.visit_id)
 FROM core.visit_invitation_registry v JOIN core.contexts c ON c.id=v.context_id AND c.tenant_id=v.tenant_id
 JOIN core.tenants t ON t.id=v.tenant_id
 WHERE v.token_hash=p_hash AND c.status='active' AND t.status='active'
$$;
-- A public visitor has no platform membership. Check only the entitlement of
-- the invitation identified by its opaque hash, across the whole hierarchy.
-- The function returns no contact, account, or module inventory.
CREATE FUNCTION core.visit_invitation_enabled(p_hash text) RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE
 SET search_path=pg_catalog,core AS $$
 WITH RECURSIVE target AS (
  SELECT v.tenant_id,v.context_id FROM core.visit_invitation_registry v
  JOIN core.tenants t ON t.id=v.tenant_id AND t.status='active'
  WHERE v.token_hash=p_hash
 ), lineage AS (
  SELECT c.id,c.parent_id,c.tenant_id,c.status FROM core.contexts c JOIN target t ON c.id=t.context_id AND c.tenant_id=t.tenant_id
  UNION ALL SELECT c.id,c.parent_id,c.tenant_id,c.status FROM core.contexts c JOIN lineage l ON c.id=l.parent_id AND c.tenant_id=l.tenant_id
 )
 SELECT EXISTS(SELECT 1 FROM target) AND EXISTS(SELECT 1 FROM lineage)
  AND NOT EXISTS(SELECT 1 FROM lineage l CROSS JOIN unnest(ARRAY['condo.residents','condo.visitors']) required(module_id)
   WHERE l.status<>'active' OR NOT EXISTS(SELECT 1 FROM core.module_entitlements e WHERE e.tenant_id=l.tenant_id AND e.context_id=l.id AND e.module_id=required.module_id AND e.enabled))
$$;
CREATE FUNCTION core.remove_visit_invitation(p_hash text,p_visit uuid) RETURNS void LANGUAGE sql SECURITY DEFINER
 SET search_path=pg_catalog,core AS $$
 DELETE FROM core.visit_invitation_registry WHERE token_hash=p_hash AND visit_id=p_visit
  AND tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)
$$;
REVOKE ALL ON FUNCTION core.register_visit_invitation(text,uuid),core.visit_invitation_scope(text),core.visit_invitation_enabled(text),core.remove_visit_invitation(text,uuid) FROM PUBLIC;
-- Run by an authorized background worker with a transaction context. Link
-- expiration is independent of a registered visit and does not claim that
-- a physical credential has been revoked.
CREATE FUNCTION community.expire_visit_links() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,core,community AS $$
DECLARE expired_count integer;
BEGIN
 IF coalesce(current_setting('app.tenant_id',true),'')='' OR coalesce(current_setting('app.context_id',true),'')='' THEN
  RAISE EXCEPTION 'Context required' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(current_setting('app.context_id',true),740162));
 UPDATE community.visits SET status='expired' WHERE tenant_id::text=current_setting('app.tenant_id',true)
  AND context_id::text=current_setting('app.context_id',true) AND status='invited' AND (token_expires_at<=now() OR ends_at<=now());
 GET DIAGNOSTICS expired_count=ROW_COUNT;
 DELETE FROM core.visit_invitation_registry r USING community.visits v
  WHERE r.tenant_id=v.tenant_id AND r.context_id=v.context_id AND r.visit_id=v.id
   AND v.tenant_id::text=current_setting('app.tenant_id',true) AND v.context_id::text=current_setting('app.context_id',true)
   AND (v.token_expires_at<=now() OR v.status IN ('cancelled','expired'));
 RETURN expired_count;
END $$;
REVOKE ALL ON FUNCTION community.expire_visit_links() FROM PUBLIC;
-- An authorization and its equipment state are independent of invitation,
-- reservation, or account status. No row implies that hardware is ready.
CREATE TABLE community.access_authorizations (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 person_id uuid NOT NULL, access_point_id uuid NOT NULL, visit_id uuid, reservation_id uuid,
 valid_from timestamptz NOT NULL, valid_until timestamptz NOT NULL,
 desired_state text NOT NULL CHECK(desired_state IN ('enabled','revoked')),
 observed_state text NOT NULL DEFAULT 'unknown' CHECK(observed_state IN ('unknown','enabled','revoked','failed')),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,context_id,id), CHECK(valid_until>valid_from),
 CHECK(valid_from=date_trunc('milliseconds',valid_from)), CHECK(valid_until=date_trunc('milliseconds',valid_until)),
 CHECK((visit_id IS NOT NULL)::integer+(reservation_id IS NOT NULL)::integer<=1),
 FOREIGN KEY(tenant_id,context_id,person_id) REFERENCES ops.people(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,access_point_id) REFERENCES community.access_points(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,visit_id) REFERENCES community.visits(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id,reservation_id) REFERENCES community.reservations(tenant_id,context_id,id)
);
CREATE TABLE community.access_tasks (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 authorization_id uuid NOT NULL, revision bigint NOT NULL CHECK(revision>0),
 operation text NOT NULL CHECK(operation IN ('apply','revoke')),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','processing','confirmed','failed','superseded')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0), next_attempt_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(authorization_id,revision),
 FOREIGN KEY(tenant_id,context_id,authorization_id) REFERENCES community.access_authorizations(tenant_id,context_id,id)
);
CREATE INDEX community_access_tasks_due_idx ON community.access_tasks(next_attempt_at) WHERE state IN ('pending','failed');
DO $policies$ DECLARE t regclass; BEGIN
 FOREACH t IN ARRAY ARRAY['community.locations'::regclass,'community.roles'::regclass,'community.assignments'::regclass,'community.access_points'::regclass,'community.location_access_points'::regclass,'community.policies'::regclass,'community.reservations'::regclass,'community.visits'::regclass,'community.access_authorizations'::regclass,'community.access_tasks'::regclass] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY scope ON %s USING(tenant_id::text=current_setting(''app.tenant_id'',true) AND context_id::text=current_setting(''app.context_id'',true)) WITH CHECK(tenant_id::text=current_setting(''app.tenant_id'',true) AND context_id::text=current_setting(''app.context_id'',true))',t);
 END LOOP;
END $policies$;
REVOKE ALL ON SCHEMA community FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA community FROM PUBLIC;

-- Application role grants for the isolated community API.
GRANT USAGE ON SCHEMA community TO noduos_app;
GRANT SELECT, INSERT, UPDATE ON community.locations TO noduos_app;
GRANT SELECT, INSERT ON community.roles, community.assignments, community.access_points, community.policies TO noduos_app;
GRANT SELECT, INSERT, UPDATE ON community.reservations, community.visits TO noduos_app;
GRANT SELECT ON community.access_authorizations TO noduos_app;
GRANT EXECUTE ON FUNCTION community.attach_existing_spaces() TO noduos_app;
GRANT EXECUTE ON FUNCTION core.register_visit_invitation(text,uuid), core.visit_invitation_scope(text), core.visit_invitation_enabled(text), core.remove_visit_invitation(text,uuid) TO noduos_app;
