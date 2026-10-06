import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
const db=new pg.Client({host:'/var/run/postgresql',user:'postgres',database:'noduos_restore_accounts_20261006'});await db.connect();
const q=(text,values=[])=>db.query(text,values);let checks=0;const check=value=>{assert.ok(value);checks++;};
const tenant=randomUUID(),master=randomUUID(),actor=randomUUID(),child=randomUUID(),manager=randomUUID();
async function scope(context,user){await q("SELECT set_config('app.tenant_id',$1,true),set_config('app.context_id',$2,true),set_config('app.user_id',$3,true)",[tenant,context,user]);}
try{
 await q('BEGIN');
 await q("INSERT INTO core.tenants(id,slug,display_name) VALUES($1,$2,'Synthetic accounts')",[tenant,'test-'+tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,brand_name,brand_color) VALUES($1,$2,'master','Synthetic master','Synthetic master','#00A37A')",[master,tenant]);
 await q("INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params) VALUES($1,$2,'Synthetic owner',$3,$4,'{}')",[actor,actor+'@example.invalid','0'.repeat(32),'0'.repeat(128)]);
 await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES(gen_random_uuid(),$1,$2,$3,'owner')",[actor,tenant,master]);
 for(const module of ['condo.management','condo.network'])await q('INSERT INTO core.module_entitlements(tenant_id,context_id,module_id,enabled) VALUES($1,$2,$3,true)',[tenant,master,module]);
 await q('SET LOCAL ROLE noduos_app');await scope(master,actor);
 const email='manager-'+child+'@example.invalid';
 const result=(await q('SELECT core.provision_child_with_manager($1,$2,NULL,NULL,$3,$4,$5,$6,$7,$8,$9) AS data',[child,'Partner synthetic',['condo.management','condo.network'],'Manager synthetic',email,'1'.repeat(32),'2'.repeat(128),JSON.stringify({N:16384,r:8,p:1,keylen:64}),randomUUID()])).rows[0].data;
 check(result.kind==='partner');check(result.manager.email===email);check(result.manager.initialPasswordRequired===true);
 await q('RESET ROLE');
 const managerRow=(await q('SELECT id,initial_password_required FROM core.users WHERE email=$1',[email])).rows[0];check(managerRow.initial_password_required===true);
 check((await q("SELECT role FROM core.memberships WHERE user_id=$1 AND context_id=$2",[managerRow.id,child])).rows[0].role==='owner');
 await q("INSERT INTO core.user_sessions(id,user_id,tenant_id,context_id,access_token_hash,refresh_token_hash,access_expires_at,refresh_expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '1 hour',now()+interval '1 day'),($7,$2,$3,$4,$8,$9,now()+interval '1 hour',now()+interval '1 day')",[manager,managerRow.id,tenant,child,'3'.repeat(64),'4'.repeat(64),randomUUID(),'5'.repeat(64),'6'.repeat(64)]);
 await q('SET LOCAL ROLE noduos_app');
 await scope(child,managerRow.id);check((await q('SELECT core.current_context_info() AS info')).rows[0].info.initialPasswordRequired===true);
 await q('SELECT core.complete_initial_password($1,$2,$3,$4,$5)',[manager,'7'.repeat(32),'8'.repeat(128),JSON.stringify({N:16384,r:8,p:1,keylen:64}),randomUUID()]);
 await q('RESET ROLE');
 check((await q('SELECT initial_password_required FROM core.users WHERE id=$1',[managerRow.id])).rows[0].initial_password_required===false);
 check((await q('SELECT revoked_at IS NOT NULL AS revoked FROM core.user_sessions WHERE id=$1',[manager])).rows[0].revoked===false);
 check((await q('SELECT revoked_at IS NOT NULL AS revoked FROM core.user_sessions WHERE user_id=$1 AND id<>$2',[managerRow.id,manager])).rows[0].revoked===true);
 await q('SET LOCAL ROLE noduos_app');await scope(master,actor);await q('SAVEPOINT duplicate_manager');
 await assert.rejects(q('SELECT core.provision_child_with_manager($1,$2,NULL,NULL,$3,$4,$5,$6,$7,$8,$9)',[randomUUID(),'Duplicate synthetic',['condo.management'],'Other synthetic',email,'1'.repeat(32),'2'.repeat(128),JSON.stringify({}),randomUUID()]),{code:'23505'});checks++;
 await q('ROLLBACK TO SAVEPOINT duplicate_manager');await q('RESET ROLE');
 check((await q('SELECT count(*)::int AS n FROM core.contexts WHERE tenant_id=$1 AND name=$2',[tenant,'Duplicate synthetic'])).rows[0].n===0);
 console.log(`PASS: ${checks} manager-account assertions; child account isolation, first-login password rotation, session revocation and duplicate-email safety. Fixtures rolled back.`);
}finally{await q('ROLLBACK');await db.end();}
