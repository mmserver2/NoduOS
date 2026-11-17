import {createHash} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
export function loadMigrations(directory) {
 directory=directory instanceof URL?fileURLToPath(directory):directory;
 const versions=new Set();
 return readdirSync(directory).filter(name=>/^\d{3}_[a-z0-9_]+\.sql$/.test(name)).sort().map(name=>{
  const version=Number(name.slice(0,3));
  if(versions.has(version))throw new Error(`Duplicate migration number: ${version}`);
  versions.add(version);
  const sql=readFileSync(join(directory,name),'utf8');
  return {version,name,sql,checksum:createHash('sha256').update(sql).digest('hex')};
 });
}
export function checkMigrationHistory(files,history) {
 const indexed=new Map(files.map(file=>[file.name,file]));
 for(const row of history)if(indexed.get(row.name)?.checksum!==row.checksum)throw new Error(`Migration changed or missing: ${row.name}`);
 const known=new Set(history.map(row=>row.name));
 const max=history.reduce((value,row)=>Math.max(value,row.version),0);
 const pending=files.filter(file=>!known.has(file.name));
 if(pending.some(file=>file.version<=max))throw new Error('Out-of-order migration: never backfill legacy numbering gaps');
 return pending;
}
export function validateNewMigration(file) {
 if(file.version<=22)throw new Error('Legacy migration requires audited baseline; replay is forbidden');
 // New migrations are plain SQL; transaction/role are owned by the runner.
 if(/^\s*(?:\\|BEGIN\s*;|COMMIT\b|ROLLBACK\b|SET\s+(?:LOCAL\s+)?(?:ROLE|SESSION\s+AUTHORIZATION)|RESET\s+ROLE)/im.test(file.sql))throw new Error(`Migration transaction/control statement forbidden: ${file.name}`);
 return file.sql;
}
