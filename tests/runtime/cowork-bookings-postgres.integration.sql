\set ON_ERROR_STOP on
-- Run only on a disposable restore with migration 030 applied. Rolls back all fixtures.
BEGIN;
-- A --no-privileges restore omits the production grants; add them transactionally.
GRANT USAGE ON SCHEMA cowork TO noduos_app;
GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA cowork TO noduos_app;
SELECT s.tenant_id AS qa_tenant,s.context_id AS qa_context,r.id AS qa_room,r.type_id AS qa_type
 FROM cowork.sites s JOIN cowork.rooms r ON r.context_id=s.context_id
 WHERE s.slug='beedo' ORDER BY r.name LIMIT 1 \gset
SELECT context_id AS qa_other_context FROM cowork.sites WHERE context_id<>:'qa_context' LIMIT 1 \gset
SET LOCAL ROLE noduos_app;
SELECT set_config('app.tenant_id', :'qa_tenant',true),set_config('app.context_id', :'qa_context',true);
INSERT INTO cowork.bookings(id,tenant_id,context_id,room_id,type_id,mode,period,blocked_period,quoted_cents,
 contact_name,contact_email,contact_phone,hold_expires_at,idempotency_key,fingerprint,public_token_hash,site_version)
 VALUES(gen_random_uuid(),:'qa_tenant',:'qa_context',:'qa_room',:'qa_type','hour',
 tstzrange('2027-11-16 12:00Z','2027-11-16 13:00Z','[)'),
 tstzrange('2027-11-16 11:45Z','2027-11-16 13:15Z','[)'),1000,
 'Teste isolado','qa@example.invalid','11999999999',now()+interval '15 minutes',gen_random_uuid(),'qa','qa',1);
DO $$ BEGIN
 BEGIN
  INSERT INTO cowork.bookings(id,tenant_id,context_id,room_id,type_id,mode,period,blocked_period,quoted_cents,
   contact_name,contact_email,contact_phone,hold_expires_at,idempotency_key,fingerprint,public_token_hash,site_version)
   VALUES(gen_random_uuid(),current_setting('app.tenant_id')::uuid,current_setting('app.context_id')::uuid,
   (SELECT id FROM cowork.rooms WHERE context_id=current_setting('app.context_id')::uuid ORDER BY name LIMIT 1),
   (SELECT type_id FROM cowork.rooms WHERE context_id=current_setting('app.context_id')::uuid ORDER BY name LIMIT 1),
   'hour',tstzrange('2027-11-16 12:30Z','2027-11-16 13:30Z','[)'),
   tstzrange('2027-11-16 12:15Z','2027-11-16 13:45Z','[)'),1000,
   'Teste colisão','qa2@example.invalid','11999999999',now()+interval '15 minutes',gen_random_uuid(),'qa2','qa2',1);
  RAISE EXCEPTION 'Overlapping booking was accepted';
 EXCEPTION WHEN exclusion_violation THEN NULL;
 END;
 IF (SELECT count(*) FROM cowork.bookings WHERE context_id=current_setting('app.context_id')::uuid)<>1 THEN
  RAISE EXCEPTION 'Booking scope unexpected';
 END IF;
END $$;
SELECT set_config('app.context_id',:'qa_other_context',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM cowork.bookings)<>0 THEN
  RAISE EXCEPTION 'Cross-context booking was visible';
 END IF;
END $$;
ROLLBACK;
