// A disposable restored database only; synthetic fixtures always roll back.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
if(process.env.PGDATABASE!=='noduos_people_test_20261021')throw Error('Disposable people test database required');
const db=new pg.Client({host:'/var/run/postgresql',user:'postgres',database:process.env.PGDATABASE});await db.connect();
const q=(s,a=[])=>db.query(s,a),id=()=>randomUUID();
const tenant=id(),master=id(),partner=id(),space=id(),other=id(),manager=id(),person=id(),visitor=id(),unit=id(),foreignUnit=id(),session=id();
const scope=async(c,u)=>q("SELECT set_config('app.tenant_id',$1,true),set_config('app.context_id',$2,true),set_config('app.user_id',$3,true)",[tenant,c,u]);
async function denied(sql,args=[]){await q('SAVEPOINT denied');try{await q(sql,args);assert.fail('Expected denial');}catch(e){if(e.code==='ERR_ASSERTION')throw e;assert.ok(['42501','23505','23503','23514','22023'].includes(e.code),e.message);}finally{await q('ROLLBACK TO SAVEPOINT denied');}}
try{
 await q('BEGIN');
 await q("INSERT INTO core.tenants(id,slug,display_name) VALUES($1,$2,'People test')",[tenant,'people-'+tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,brand_name) VALUES($1,$2,'master','People master','People master')",[master,tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,brand_name) VALUES($1,$2,'partner','People partner',$3,'People partner')",[partner,tenant,master]);
 for(const c of [space,other])await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,organization_type,brand_name) VALUES($1,$2,'organization','People space',$3,'condominium','People space')",[c,tenant,partner]);
 await q("INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params) VALUES($1,$2,'People manager',$3,$4,'{}')",[manager,manager+'@example.invalid','a'.repeat(32),'b'.repeat(128)]);
 for(const c of [space,other])await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES($1,$2,$3,$4,'owner')",[id(),manager,tenant,c]);
 for(const [p,c] of [[person,space],[visitor,space]])await q("INSERT INTO ops.people(id,tenant_id,context_id,name,email,status) VALUES($1,$2,$3,'People test',$4,'active')",[p,tenant,c,p+'@example.invalid']);
 for(const [u,c] of [[unit,space],[foreignUnit,other]]){await q("INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) VALUES($1,$2,$3,'Unit test','active')",[u,tenant,c]);await q("INSERT INTO community.locations(id,tenant_id,context_id,kind) VALUES($1,$2,$3,'unit')",[u,tenant,c]);}
 await q('SET LOCAL ROLE noduos_app');await scope(space,manager);
 const profile={kind:'resident',unitId:unit,spaceIds:[unit],validFrom:null,validUntil:null};
 await denied('SELECT core.save_person_profile($1,$2)',[person,{...profile,spaceIds:[foreignUnit]}]);
 await denied('SELECT core.save_person_profile($1,$2)',[person,{...profile,unitId:foreignUnit}]);
 await q('SELECT core.save_person_profile($1,$2)',[person,profile]);
 const provision=async(p)=> (await q('SELECT core.ensure_person_portal($1,$2,$3,$4,$5) AS data',[p,'c'.repeat(32),'d'.repeat(128),'{}',id()])).rows[0].data;
 assert.equal((await provision(person)).created,true);assert.equal((await provision(person)).created,false);
 const summary=(await q('SELECT core.person_profile_summary($1) AS p',[person])).rows[0].p;
 assert.equal(summary.kind,'resident');assert.equal(summary.spaces[0].id,unit);assert.equal(summary.portal.linked,true);
 await q('RESET ROLE');const user=(await q('SELECT user_id FROM ops.person_account_links WHERE person_id=$1',[person])).rows[0].user_id;
 await q("INSERT INTO core.user_sessions(id,user_id,tenant_id,context_id,access_token_hash,refresh_token_hash,access_expires_at,refresh_expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '1 hour',now()+interval '1 day')",[session,user,tenant,space,'1'.repeat(64),'2'.repeat(64)]);
 await q('SET LOCAL ROLE noduos_app');await scope(space,user);
 assert.equal((await q('SELECT core.current_context_info() AS i')).rows[0].i.passwordChangeSuggested,true);
 assert.equal((await q('SELECT core.portal_self() AS p')).rows[0].p.profile.spaces[0].id,unit);
 await denied('SELECT core.ensure_person_portal($1,$2,$3,$4,$5)',[person,'e'.repeat(32),'f'.repeat(128),'{}',id()]);
 await denied('SELECT core.current_context_info_before_people()');
 await q('SELECT core.person_first_access($1,NULL,NULL,NULL,$2)',[session,id()]);
 assert.equal((await q('SELECT core.current_context_info() AS i')).rows[0].i.passwordChangeSuggested,false);
 await q('RESET ROLE');assert.equal((await q('SELECT password_hash FROM core.users WHERE id=$1',[user])).rows[0].password_hash,'d'.repeat(128));
 // Existing global account in another space: preserve its credential, always.
 await q('UPDATE ops.people SET email=$1 WHERE id=$2',[person+'@example.invalid',visitor]);
 await q('SET LOCAL ROLE noduos_app');await scope(space,manager);await denied('SELECT core.ensure_person_portal($1,$2,$3,$4,$5)',[visitor,'e'.repeat(32),'f'.repeat(128),'{}',id()]);
 await q('RESET ROLE');await q('UPDATE ops.people SET context_id=$1,email=$2 WHERE id=$3',[other,person+'@example.invalid',visitor]);
 await q('SET LOCAL ROLE noduos_app');await scope(other,manager);assert.equal((await provision(visitor)).created,false);
 await q('RESET ROLE');assert.equal((await q('SELECT password_hash FROM core.users WHERE id=$1',[user])).rows[0].password_hash,'d'.repeat(128));
 await q('SET LOCAL ROLE noduos_app');await scope(other,manager);
 const now=Date.now();await q('SELECT core.save_person_profile($1,$2)',[visitor,{kind:'visitor',spaceIds:[foreignUnit],unitId:null,validFrom:new Date(now-3600000).toISOString(),validUntil:new Date(now+3600000).toISOString()}]);
 await q('RESET ROLE');assert.equal((await q('SELECT * FROM core.get_login_contexts($1)',[user])).rowCount,2);
 await q("UPDATE ops.people SET valid_from=now()-interval '2 hours',valid_until=now()-interval '1 hour' WHERE id=$1",[visitor]);
 assert.equal((await q('SELECT * FROM core.get_login_contexts($1)',[user])).rowCount,1);
 await q('SET LOCAL ROLE noduos_app');await scope(other,user);await denied('SELECT core.portal_self()');
 await q('RESET ROLE');
 // Existing access and refresh tokens must cease to authorize an expired link.
 await q("UPDATE ops.people SET person_kind='visitor',valid_from=now()-interval '2 hours',valid_until=now()-interval '1 hour' WHERE id=$1",[person]);
 assert.equal((await q("SELECT * FROM core.get_session($1,'access')",['1'.repeat(64)])).rowCount,0);
 assert.equal((await q("SELECT * FROM core.get_session($1,'refresh')",['2'.repeat(64)])).rowCount,0);
 console.log('PASS: tenant isolation, unit validation, scoped assignments, automatic account, repeated provisioning, unchanged existing credentials, optional first access, portal summary and expiry of existing sessions. Fixtures rolled back.');
}finally{await q('ROLLBACK');await db.end();}
