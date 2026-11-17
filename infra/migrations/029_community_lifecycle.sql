-- Monotonic lifecycle maintenance. No hardware operation is performed here.
CREATE INDEX community_visits_expiry_idx ON community.visits(ends_at) WHERE status IN ('invited','registered');
CREATE INDEX community_reservations_expiry_idx ON community.reservations(ends_at) WHERE status IN ('pending','confirmed');

CREATE FUNCTION community.record_closure() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,community,core,ops AS $$
DECLARE a community.access_authorizations; resource text;
BEGIN
 IF NEW.status NOT IN ('cancelled','expired') OR NEW.status=OLD.status THEN RETURN NEW; END IF;
 resource:=CASE WHEN TG_TABLE_NAME='visits' THEN 'CommunityVisit' ELSE 'CommunityReservation' END;
 -- Revision is advanced atomically with the closing intent. A stale apply
 -- remains superseded, while observed state is never invented or reset.
 FOR a IN UPDATE community.access_authorizations x SET desired_state='revoked',revision=x.revision+1,updated_at=now()
  WHERE x.tenant_id=NEW.tenant_id AND x.context_id=NEW.context_id AND x.desired_state<>'revoked'
   AND ((TG_TABLE_NAME='visits' AND x.visit_id=NEW.id) OR (TG_TABLE_NAME='reservations' AND x.reservation_id=NEW.id))
  RETURNING x.* LOOP
  UPDATE community.access_tasks SET state='superseded' WHERE authorization_id=a.id AND revision<a.revision AND state IN ('pending','failed');
  INSERT INTO community.access_tasks(id,tenant_id,context_id,authorization_id,revision,operation)
   VALUES(gen_random_uuid(),a.tenant_id,a.context_id,a.id,a.revision,'revoke') ON CONFLICT(authorization_id,revision) DO NOTHING;
 END LOOP;
 IF TG_TABLE_NAME='visits' THEN
  DELETE FROM core.visit_invitation_registry WHERE visit_id=NEW.id AND tenant_id=NEW.tenant_id AND context_id=NEW.context_id;
  -- Only a guest with the exact original visitor window is retired. A person
  -- explicitly reclassified by the manager is never changed by this trigger.
  UPDATE ops.people p SET status='inactive',updated_at=now()
   WHERE p.id=NEW.visitor_person_id AND p.tenant_id=NEW.tenant_id AND p.context_id=NEW.context_id
    AND p.person_kind='visitor' AND p.valid_from=NEW.starts_at AND p.valid_until=NEW.ends_at
    AND NOT EXISTS(SELECT 1 FROM community.visits v WHERE v.visitor_person_id=p.id AND v.id<>NEW.id AND v.status='registered' AND v.ends_at>now());
 END IF;
 INSERT INTO core.audit_log(tenant_id,context_id,action,resource_type,resource_id,correlation_id,metadata)
  VALUES(NEW.tenant_id,NEW.context_id,'community.lifecycle.'||NEW.status,resource,NEW.id::text,gen_random_uuid(),jsonb_build_object('previousStatus',OLD.status,'physicalRemovalConfirmed',false));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION community.record_closure() FROM PUBLIC,noduos_app;
CREATE TRIGGER visit_closure AFTER UPDATE OF status ON community.visits FOR EACH ROW EXECUTE FUNCTION community.record_closure();
CREATE TRIGGER reservation_closure AFTER UPDATE OF status ON community.reservations FOR EACH ROW EXECUTE FUNCTION community.record_closure();

-- An unparameterized, narrowly scoped definer function: callers cannot select
-- a tenant, advance time, grant access or read another customer's records.
-- It deliberately runs even when a commercial module is disabled.
CREATE FUNCTION community.maintain_lifecycle() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,community,core AS $$
DECLARE scope record; changed integer; visits_count integer:=0; reservations_count integer:=0;
BEGIN
 IF NOT pg_try_advisory_xact_lock(740162,291021) THEN RETURN jsonb_build_object('busy',true); END IF;
 FOR scope IN
  SELECT tenant_id,context_id FROM (
   SELECT tenant_id,context_id FROM community.visits WHERE (status='invited' AND token_expires_at<=now()) OR (status IN ('invited','registered') AND ends_at<=now())
   UNION SELECT tenant_id,context_id FROM community.reservations WHERE status IN ('pending','confirmed') AND ends_at<=now()
  ) due ORDER BY tenant_id,context_id LIMIT 50
 LOOP
  -- Same community lock order as request writers; skip busy contexts rather
  -- than blocking interactive operations. The next run resumes from the DB.
  IF NOT pg_try_advisory_xact_lock(hashtextextended(scope.context_id::text,740162)) THEN CONTINUE; END IF;
  UPDATE community.visits SET status='expired' WHERE id IN (
   SELECT id FROM community.visits WHERE tenant_id=scope.tenant_id AND context_id=scope.context_id
    AND ((status='invited' AND token_expires_at<=now()) OR (status IN ('invited','registered') AND ends_at<=now())) ORDER BY ends_at,id LIMIT 200
  );
  GET DIAGNOSTICS changed=ROW_COUNT; visits_count:=visits_count+changed;
  UPDATE community.reservations SET status='expired' WHERE id IN (
   SELECT id FROM community.reservations WHERE tenant_id=scope.tenant_id AND context_id=scope.context_id AND status IN ('pending','confirmed') AND ends_at<=now() ORDER BY ends_at,id LIMIT 200
  );
  GET DIAGNOSTICS changed=ROW_COUNT; reservations_count:=reservations_count+changed;
 END LOOP;
 RETURN jsonb_build_object('visitsExpired',visits_count,'reservationsExpired',reservations_count);
END $$;
REVOKE ALL ON FUNCTION community.maintain_lifecycle() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION community.maintain_lifecycle() TO noduos_app;
