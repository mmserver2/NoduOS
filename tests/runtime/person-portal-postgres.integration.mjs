// Run only on the isolated restored database. All synthetic fixtures roll back.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
const database=process.env.PGDATABASE;
if(database!=='noduos_evolution_test_20261016')throw new Error('Isolated database required');
const db=new pg.Client({host:'/var/run/postgresql',user:'postgres',database});await db.connect();
const q=(sql,args=[])=>db.query(sql,args);
const tenant=randomUUID(),master=randomUUID(),partner=randomUUID(),space=randomUUID(),other=randomUUID(),manager=randomUUID(),person=randomUUID(),second=randomUUID();
const hash=value=>createHash('sha256').update(value).digest('hex');
async function scope(context,user){await q("SELECT set_config('app.tenant_id',$1,true),set_config('app.context_id',$2,true),set_config('app.user_id',$3,true)",[tenant,context,user]);}
async function denied(sql,args=[]){await q('SAVEPOINT rejection');try{await q(sql,args);assert.fail('Expected rejection');}catch(e){if(e.code==='ERR_ASSERTION')throw e;assert.ok(['42501','23505','22023'].includes(e.code),e.message);}finally{await q('ROLLBACK TO SAVEPOINT rejection');}}
try{
 await q('BEGIN');
 await q("INSERT INTO core.tenants(id,slug,display_name) VALUES($1,$2,'Portal synthetic')",[tenant,'portal-'+tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,brand_name) VALUES($1,$2,'master','Portal master','Portal master')",[master,tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,brand_name) VALUES($1,$2,'partner','Portal partner',$3,'Portal partner')",[partner,tenant,master]);
 for(const id of [space,other])await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,organization_type,brand_name) VALUES($1,$2,'organization','Portal space',$3,'coworking','Portal brand')",[id,tenant,partner]);
 await q("INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params) VALUES($1,$2,'Portal manager',$3,$4,'{}')",[manager,manager+'@example.invalid','a'.repeat(32),'b'.repeat(128)]);
 for(const id of [space,other])await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES($1,$2,$3,$4,'owner')",[randomUUID(),manager,tenant,id]);
 const email=person+'@example.invalid';
 for(const [id,context] of [[person,space],[second,other]])await q("INSERT INTO ops.people(id,tenant_id,context_id,name,email,status) VALUES($1,$2,$3,'Portal person',$4,'active')",[id,tenant,context,email]);
 await q('SET LOCAL ROLE noduos_app');await scope(space,manager);
 await denied('SELECT core.issue_portal_invitation($1,$2,$3)',[second,hash('cross'),randomUUID()]);
 await q('SELECT core.issue_portal_invitation($1,$2,$3)',[person,hash('first'),randomUUID()]);
 await q('SELECT core.issue_portal_invitation($1,$2,$3)',[person,hash('replacement'),randomUUID()]);
 assert.equal((await q('SELECT core.portal_invitation_email($1) AS email',[hash('first')])).rows[0].email,null);
 await denied('SELECT core.accept_portal_invitation($1,NULL,NULL,$2,$3,$4,$5)',[hash('first'),'c'.repeat(32),'d'.repeat(128),'{}',randomUUID()]);
 await q('SELECT core.accept_portal_invitation($1,NULL,NULL,$2,$3,$4,$5)',[hash('replacement'),'c'.repeat(32),'d'.repeat(128),'{}',randomUUID()]);
 await denied('SELECT core.accept_portal_invitation($1,NULL,NULL,$2,$3,$4,$5)',[hash('replacement'),'c'.repeat(32),'d'.repeat(128),'{}',randomUUID()]);
 await q('RESET ROLE');const user=(await q('SELECT id FROM core.users WHERE email=$1',[email])).rows[0].id;
 assert.equal((await q('SELECT role FROM core.memberships WHERE user_id=$1 AND context_id=$2',[user,space])).rows[0].role,'end_user');
 await q('SET LOCAL ROLE noduos_app');await scope(space,user);
 assert.equal((await q('SELECT core.portal_self() AS data')).rows[0].data.person.id,person);
 await denied('SELECT core.issue_portal_invitation($1,$2,$3)',[person,hash('escalate'),randomUUID()]);
 await denied('SELECT * FROM ops.portal_invitations');
 await scope(other,user);await denied('SELECT core.portal_self()');
 await scope(other,manager);await q('SELECT core.issue_portal_invitation($1,$2,$3)',[second,hash('second'),randomUUID()]);
 await denied('SELECT core.accept_portal_invitation($1,NULL,NULL,$2,$3,$4,$5)',[hash('second'),'e'.repeat(32),'f'.repeat(128),'{}',randomUUID()]);
 await q('SELECT core.accept_portal_invitation($1,$2,$3,NULL,NULL,NULL,$4)',[hash('second'),user,'d'.repeat(128),randomUUID()]);
 await scope(other,user);assert.equal((await q('SELECT core.portal_self() AS data')).rows[0].data.person.id,second);
 await scope(space,user);assert.equal((await q('SELECT core.portal_self() AS data')).rows[0].data.person.id,person);
 await q('RESET ROLE');await q("UPDATE ops.people SET status='inactive' WHERE id=$1",[person]);await q('SET LOCAL ROLE noduos_app');await scope(space,user);await denied('SELECT core.portal_self()');
 console.log('PASS: manager invitation, cross-context denial, replacement, single use, least privilege, same account across spaces, no account takeover, inactive person. Fixtures rolled back.');
}finally{await q('ROLLBACK');await db.end();}
