import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
const db=new pg.Client({host:'/var/run/postgresql',user:'postgres',database:'noduos_restore_accounts_20261006'});await db.connect();
const q=(text,values=[])=>db.query(text,values);const tenant=randomUUID(),master=randomUUID(),partner=randomUUID(),organization=randomUUID(),manager=randomUUID(),person=randomUUID();
async function scope(context,user){await q("SELECT set_config('app.tenant_id',$1,true),set_config('app.context_id',$2,true),set_config('app.user_id',$3,true)",[tenant,context,user]);}
try{await q('BEGIN');
 await q("INSERT INTO core.tenants(id,slug,display_name) VALUES($1,$2,'Synthetic people')",[tenant,'person-'+tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,brand_name,brand_color) VALUES($1,$2,'master','Master synthetic','Master synthetic','#00A37A')",[master,tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,brand_name) VALUES($1,$2,'partner','Partner synthetic',$3,'Partner synthetic')",[partner,tenant,master]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,organization_type,brand_name) VALUES($1,$2,'organization','Cowork synthetic',$3,'coworking','Cowork synthetic')",[organization,tenant,partner]);
 await q("INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params) VALUES($1,$2,'Synthetic manager',$3,$4,'{}')",[manager,manager+'@example.invalid','0'.repeat(32),'0'.repeat(128)]);
 await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES(gen_random_uuid(),$1,$2,$3,'owner')",[manager,tenant,organization]);
 await q('SET LOCAL ROLE noduos_app');await scope(organization,manager);
 const email=`person-${person}@example.invalid`;const result=(await q('SELECT core.provision_person_account($1,$2,$3,$4,$5,$6,$7) AS data',[person,'Synthetic person',email,'1'.repeat(32),'2'.repeat(128),JSON.stringify({N:16384,r:8,p:1,keylen:64}),randomUUID()])).rows[0].data;
 assert.equal(result.accountIssued,true);assert.equal(result.email,email);
 await q('RESET ROLE');const account=(await q('SELECT id,initial_password_required FROM core.users WHERE email=$1',[email])).rows[0];assert.equal(account.initial_password_required,true);
 assert.equal((await q("SELECT role FROM core.memberships WHERE user_id=$1 AND context_id=$2",[account.id,organization])).rows[0].role,'viewer');
 assert.equal((await q('SELECT user_id FROM ops.people WHERE id=$1',[person])).rows[0].user_id,account.id);
 console.log('PASS: person account is scoped as viewer, linked to the person record, and requires password rotation. Fixtures rolled back.');
}finally{await q('ROLLBACK');await db.end();}
