-- Run only against a restored, isolated database after 043_flat_operations.sql.
-- All fixtures and changes are rolled back.
\set ON_ERROR_STOP on
SELECT u.tenant_id AS tenant,u.context_id AS context,m.user_id AS owner
FROM flat.units u JOIN core.memberships m ON m.context_id=u.context_id AND m.role='owner' AND m.status='active'
GROUP BY u.tenant_id,u.context_id,m.user_id HAVING count(u.id)>=2 LIMIT 1 \gset
SELECT id AS unit_a FROM flat.units WHERE context_id=:'context' ORDER BY code LIMIT 1 \gset
SELECT id AS unit_b FROM flat.units WHERE context_id=:'context' AND id<>:'unit_a' ORDER BY code LIMIT 1 \gset
BEGIN;
INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params)
SELECT gen_random_uuid(),'flat-stage-manager-a@example.invalid','Gestor A',password_salt,password_hash,password_params FROM core.users WHERE id=:'owner' RETURNING id AS manager_a \gset
INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params)
SELECT gen_random_uuid(),'flat-stage-manager-b@example.invalid','Gestor B',password_salt,password_hash,password_params FROM core.users WHERE id=:'owner' RETURNING id AS manager_b \gset
INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params)
SELECT gen_random_uuid(),'flat-stage-staff@example.invalid','Equipe A',password_salt,password_hash,password_params FROM core.users WHERE id=:'owner' RETURNING id AS staff_a \gset
INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params)
SELECT gen_random_uuid(),'flat-stage-operator@example.invalid','Recepção',password_salt,password_hash,password_params FROM core.users WHERE id=:'owner' RETURNING id AS receptionist \gset
INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES
(gen_random_uuid(),:'manager_a',:'tenant',:'context','unit_manager'),
(gen_random_uuid(),:'manager_b',:'tenant',:'context','unit_manager'),
(gen_random_uuid(),:'staff_a',:'tenant',:'context','flat_staff'),
(gen_random_uuid(),:'receptionist',:'tenant',:'context','operator');
SET LOCAL ROLE noduos_app;
SELECT set_config('app.tenant_id',:'tenant',true),set_config('app.context_id',:'context',true),set_config('app.user_id',:'owner',true);
INSERT INTO flat.agencies(id,tenant_id,context_id,name,created_by) VALUES(gen_random_uuid(),:'tenant',:'context','Administradora A',:'owner') RETURNING id AS agency_a \gset
INSERT INTO flat.agencies(id,tenant_id,context_id,name,created_by) VALUES(gen_random_uuid(),:'tenant',:'context','Administradora B',:'owner') RETURNING id AS agency_b \gset
INSERT INTO flat.agency_assignments(id,tenant_id,context_id,unit_id,agency_id,created_by) VALUES
(gen_random_uuid(),:'tenant',:'context',:'unit_a',:'agency_a',:'owner'),
(gen_random_uuid(),:'tenant',:'context',:'unit_b',:'agency_b',:'owner');
INSERT INTO flat.agency_users(id,tenant_id,context_id,agency_id,user_id,role,created_by) VALUES
(gen_random_uuid(),:'tenant',:'context',:'agency_a',:'manager_a','manager',:'owner'),
(gen_random_uuid(),:'tenant',:'context',:'agency_b',:'manager_b','manager',:'owner'),
(gen_random_uuid(),:'tenant',:'context',:'agency_a',:'staff_a','staff',:'owner');
UPDATE flat.agency_users SET work_area='cleaning' WHERE user_id=:'staff_a';
INSERT INTO flat.stays(id,tenant_id,context_id,unit_id,agency_id,guest_name,source,check_in,check_out,guest_count,created_by)
VALUES(gen_random_uuid(),:'tenant',:'context',:'unit_a',:'agency_a','Hóspede de teste','direct',now()+interval '1 day',now()+interval '2 days',1,:'owner') RETURNING id AS stay_a \gset
DO $test$ BEGIN
  BEGIN
    INSERT INTO flat.stays(id,tenant_id,context_id,unit_id,agency_id,guest_name,source,check_in,check_out,guest_count,created_by)
    VALUES(gen_random_uuid(),current_setting('app.tenant_id')::uuid,current_setting('app.context_id')::uuid,
      (SELECT unit_id FROM flat.stays WHERE guest_name='Hóspede de teste' LIMIT 1),
      (SELECT agency_id FROM flat.stays WHERE guest_name='Hóspede de teste' LIMIT 1),
      'Conflito','direct',now()+interval '1 day 1 hour',now()+interval '2 days',1,current_setting('app.user_id')::uuid);
    RAISE EXCEPTION 'Uma hospedagem sobreposta foi aceita';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
END $test$;
INSERT INTO flat.tasks(id,tenant_id,context_id,unit_id,agency_id,kind,title,assigned_user_id,created_by)
VALUES(gen_random_uuid(),:'tenant',:'context',:'unit_a',:'agency_a','cleaning','Limpeza atribuída',:'staff_a',:'owner');
INSERT INTO flat.tasks(id,tenant_id,context_id,unit_id,agency_id,kind,title,created_by)
VALUES(gen_random_uuid(),:'tenant',:'context',:'unit_a',:'agency_a','cleaning','Outra limpeza',:'owner');
INSERT INTO flat.stay_finance(stay_id,tenant_id,context_id,agency_id,gross_cents,updated_by)
VALUES(:'stay_a',:'tenant',:'context',:'agency_a',10000,:'owner');
SELECT set_config('app.user_id',:'manager_a',true);
DO $test$ BEGIN
  IF (SELECT count(*) FROM flat.units)<>1 OR (SELECT count(*) FROM flat.stays)<>1 OR (SELECT count(*) FROM flat.stay_finance)<>1 THEN
    RAISE EXCEPTION 'A administradora A não vê exatamente seus dados'; END IF;
END $test$;
SELECT set_config('app.user_id',:'manager_b',true);
DO $test$ BEGIN
  IF (SELECT count(*) FROM flat.units)<>1 OR (SELECT count(*) FROM flat.stays)<>0 OR (SELECT count(*) FROM flat.stay_finance)<>0 THEN
    RAISE EXCEPTION 'A administradora B viu dados alheios'; END IF;
END $test$;
SELECT set_config('app.user_id',:'staff_a',true);
DO $test$ BEGIN
  IF (SELECT count(*) FROM flat.tasks)<>1 OR (SELECT count(*) FROM flat.stays)<>0 OR (SELECT count(*) FROM flat.stay_finance)<>0 THEN
    RAISE EXCEPTION 'A equipe viu tarefas alheias, hospedagens ou valores'; END IF;
END $test$;
SELECT set_config('app.user_id',:'receptionist',true);
DO $test$ BEGIN
  IF (SELECT count(*) FROM flat.stays)<>1 OR (SELECT count(*) FROM flat.stay_finance)<>0 THEN
    RAISE EXCEPTION 'A recepção não respeitou a separação financeira'; END IF;
END $test$;
ROLLBACK;
\echo PASS: concorrência, isolamento entre administradoras, equipe e recepção
