import pg from 'pg';
import {fileURLToPath} from 'node:url';
import {loadMigrations,checkMigrationHistory,validateNewMigration} from './migration-files.mjs';
const [mode,evidence,...extra]=process.argv.slice(2);
if(!['status','baseline','apply'].includes(mode)||extra.length||(mode!=='baseline'&&evidence)||
   (mode==='baseline'&&(!evidence||!/^noduos-full-\d{8}T\d{6}Z$/.test(evidence))))throw new Error('Usage: migrate-runtime.mjs status | baseline noduos-full-YYYYMMDDTHHMMSSZ | apply');
const files=loadMigrations(fileURLToPath(new URL('../infra/migrations/',import.meta.url)));
const client=new pg.Client({host:process.env.PGHOST||'/var/run/postgresql',database:process.env.PGDATABASE||'noduos',user:process.env.PGUSER||'postgres',application_name:'noduos-migration-runner'});
await client.connect();
try {
 if(mode==='status') {
  await client.query('BEGIN READ ONLY');
  const exists=(await client.query("SELECT to_regclass('deployment.schema_migrations') IS NOT NULL AS present")).rows[0].present;
  if(!exists)console.log(JSON.stringify({initialized:false,action:'audited_baseline_required'}));
  else {
   const history=(await client.query('SELECT version,name,checksum,origin FROM deployment.schema_migrations ORDER BY version')).rows;
   console.log(JSON.stringify({initialized:true,recorded:history.length,pending:checkMigrationHistory(files,history).map(f=>f.name)}));
  }
  await client.query('COMMIT');
 } else {
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout='5s'");await client.query("SET LOCAL statement_timeout='60s'");
  await client.query('SELECT pg_advisory_xact_lock(19801016)');
  await client.query('SET LOCAL ROLE noduos_owner');
  await client.query('CREATE SCHEMA IF NOT EXISTS deployment AUTHORIZATION noduos_owner');
  await client.query(`CREATE TABLE IF NOT EXISTS deployment.schema_migrations (
   version integer PRIMARY KEY,name text NOT NULL UNIQUE,checksum text NOT NULL CHECK(length(checksum)=64),
   origin text NOT NULL CHECK(origin IN ('baseline_observed','applied')),evidence text,
   recorded_at timestamptz NOT NULL DEFAULT now())`);
  await client.query('REVOKE ALL ON SCHEMA deployment FROM PUBLIC');
  await client.query('REVOKE ALL ON deployment.schema_migrations FROM PUBLIC,noduos_app');
  const history=(await client.query('SELECT version,name,checksum FROM deployment.schema_migrations ORDER BY version')).rows;
  if(mode==='baseline') {
   if(history.length)throw new Error('Baseline already initialized; refusing replacement');
   for(const table of ['core.contexts','core.users','ops.people','ops.network_tunnels','cowork.sites','cowork.photos']) {
    if(!(await client.query('SELECT to_regclass($1) IS NOT NULL AS present',[table])).rows[0].present)throw new Error(`Baseline prerequisite missing: ${table}`);
   }
   const legacy=files.filter(f=>f.version<=22);
   if(legacy.length!==20||legacy.at(-1)?.version!==22)throw new Error('Unexpected legacy migration inventory');
   for(const f of legacy)await client.query("INSERT INTO deployment.schema_migrations(version,name,checksum,origin,evidence) VALUES($1,$2,$3,'baseline_observed',$4)",[f.version,f.name,f.checksum,evidence]);
   console.log(`Recorded ${legacy.length} observed legacy files; no historical SQL replayed`);
  } else {
   if(!history.length)throw new Error('Audited baseline required before applying migrations');
   for(const f of checkMigrationHistory(files,history)) {
    await client.query(validateNewMigration(f));
    await client.query("INSERT INTO deployment.schema_migrations(version,name,checksum,origin) VALUES($1,$2,$3,'applied')",[f.version,f.name,f.checksum]);
    console.log(`Applied ${f.name}`);
   }
  }
  await client.query('COMMIT');
 }
} catch(error) {
 await client.query('ROLLBACK').catch(()=>{});
 const diagnostic=process.env.NODUOS_MIGRATION_DIAGNOSTICS==='1'&&process.env.PGDATABASE!=='noduos';
 console.error(JSON.stringify({code:error.code||'MIGRATION_FAILED',message:diagnostic||!error.code?error.message:'Database rejected migration; transaction rolled back'}));process.exitCode=1;
} finally {await client.end();}
