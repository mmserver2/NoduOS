// One-time audited reconciliation for SQL already installed outside the runner.
// It records history only after checking the expected production schema.
import pg from 'pg';
import {fileURLToPath} from 'node:url';
import {loadMigrations,checkMigrationHistory} from './migration-files.mjs';

if(process.argv[2]!=='audit-and-record' || process.argv.length!==3)
 throw new Error('Usage: reconcile-observed-035-042.mjs audit-and-record');
const database=process.env.PGDATABASE||'';
if(!['noduos','noduos_flat_migration_rehearsal_20261025','noduos_flat_migration_rehearsal2_20261025','noduos_flat_migration_rehearsal3_20261025'].includes(database))
 throw new Error('Unexpected database; explicit PGDATABASE required');
const files=loadMigrations(fileURLToPath(new URL('../infra/migrations/',import.meta.url)));
const names=['035_client_retirement.sql','036_partner_structure_person_policies.sql','037_partner_structure_blocks.sql','038_router_auto_identification.sql','040_master_operations.sql','041_manager_overview.sql','042_manager_wall_empty_slots.sql'];
const client=new pg.Client({host:process.env.PGHOST||'/var/run/postgresql',database,user:process.env.PGUSER||'postgres',application_name:'noduos-observed-migration-audit'});
await client.connect();
try{
 await client.query('BEGIN');
 await client.query("SET LOCAL lock_timeout='5s'");
 await client.query('SELECT pg_advisory_xact_lock(19801016)');
 const history=(await client.query('SELECT version,name,checksum FROM deployment.schema_migrations ORDER BY version')).rows;
 if(Math.max(...history.map(row=>row.version))!==34)throw new Error('Expected history through version 034 only');
 const pending=checkMigrationHistory(files,history);
 if(names.some((name,index)=>pending[index]?.name!==name))throw new Error('Unexpected pending migration order');
 const checks=[
  ['035 retirement table',"to_regclass('core.context_retirements') IS NOT NULL"],
  ['035 deferred retry column',"EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='core' AND table_name='context_retirements' AND column_name='next_attempt_at')"],
  ['035 restricted device removal',"EXISTS(SELECT 1 FROM pg_constraint WHERE conname='person_device_access_device_id_fkey' AND conrelid='ops.person_device_access'::regclass AND confdeltype='r')"],
  ['035 retirement functions',"to_regprocedure('core.child_retirement_scope(uuid,boolean,text,uuid)') IS NOT NULL AND to_regprocedure('core.advance_child_retirement(uuid,text,uuid)') IS NOT NULL AND to_regprocedure('core.reprovision_child_with_manager(uuid,text,text,text,text,text,text[],text,text,uuid)') IS NOT NULL AND to_regprocedure('core.defer_child_retirement(uuid,integer)') IS NOT NULL AND to_regprocedure('core.pending_child_retirements()') IS NOT NULL"],
  ['036 policy columns',"(SELECT count(*) FROM information_schema.columns WHERE table_schema='community' AND table_name='policies' AND column_name IN ('person_id','managed_by_people'))=2"],
  ['036 policy FK/index',"EXISTS(SELECT 1 FROM pg_constraint WHERE conname='policy_person_scope_fk' AND conrelid='community.policies'::regclass) AND to_regclass('community.policy_person_scope') IS NOT NULL"],
  ['036 person choices',"EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='ops' AND table_name='people' AND column_name='actions_configured')"],
  ['036 permission functions',"to_regprocedure('core.save_person_actions(uuid,jsonb,uuid)') IS NOT NULL AND to_regprocedure('core.save_person_profile_before_036(uuid,jsonb)') IS NOT NULL"],
  ['037 layout column',"EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='core' AND table_name='contexts' AND column_name='structure_layout')"],
  ['037 structure wrappers',"to_regprocedure('core.partner_structure(uuid,text,jsonb,uuid)') IS NOT NULL AND to_regprocedure('core.partner_structure_before_037(uuid,text,jsonb,uuid)') IS NOT NULL"],
  ['038 router fields',"(SELECT is_nullable FROM information_schema.columns WHERE table_schema='ops' AND table_name='network_tunnels' AND column_name='router_ip')='YES' AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='ops' AND table_name='network_tunnels' AND column_name='router_ip_auto') AND EXISTS(SELECT 1 FROM pg_constraint WHERE conname='network_router_required_for_peer' AND conrelid='ops.network_tunnels'::regclass)"],
  ['040 master function',"to_regprocedure('core.master_operations()') IS NOT NULL AND has_function_privilege('noduos_app','core.master_operations()','EXECUTE')"],
  ['041 manager tables',"to_regclass('ops.manager_camera_slots') IS NOT NULL AND to_regclass('ops.facial_access_events') IS NOT NULL AND to_regclass('community.manager_open_attempts') IS NOT NULL"],
  ['041 row security',"(SELECT count(*) FROM pg_class WHERE oid IN ('ops.manager_camera_slots'::regclass,'ops.facial_access_events'::regclass,'community.manager_open_attempts'::regclass) AND relrowsecurity AND relforcerowsecurity)=3 AND (SELECT count(*) FROM pg_policies WHERE (schemaname,tablename) IN (('ops','manager_camera_slots'),('ops','facial_access_events'),('community','manager_open_attempts')) AND policyname='scope')=3"],
  ['042 empty camera slots',"(SELECT is_nullable FROM information_schema.columns WHERE table_schema='ops' AND table_name='manager_camera_slots' AND column_name='device_id')='YES'"],
 ];
 for(const [name,expression] of checks){
  const result=(await client.query(`SELECT (${expression}) AS ok`)).rows[0].ok;
  if(!result)throw new Error(`Observed-schema check failed: ${name}`);
 }
 for(const name of names){
  const file=files.find(entry=>entry.name===name);
  if(!file)throw new Error(`Migration missing: ${name}`);
  await client.query("INSERT INTO deployment.schema_migrations(version,name,checksum,origin,evidence) VALUES($1,$2,$3,'baseline_observed',$4)",[file.version,file.name,file.checksum,'production-schema-audit-20261025-flat-rollout']);
 }
 await client.query('COMMIT');
 console.log(`Audited and recorded ${names.length} observed migrations in ${database}`);
}catch(error){await client.query('ROLLBACK').catch(()=>{});console.error(error.message);process.exitCode=1;}finally{await client.end();}
