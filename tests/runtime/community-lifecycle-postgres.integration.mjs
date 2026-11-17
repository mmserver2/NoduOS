import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
if(process.env.PGDATABASE!=='noduos_lifecycle_test_20261021')throw Error('Disposable lifecycle database required');
const db=new pg.Client({host:'/var/run/postgresql',user:'postgres',database:process.env.PGDATABASE});await db.connect();
const q=(s,a=[])=>db.query(s,a),id=()=>randomUUID(),tenant=id(),master=id(),partner=id(),context=id(),other=id(),place=id(),person=id(),guest=id(),visit=id(),point=id(),auth=id(),task=id(),booking=id();
try{
 await q('BEGIN');
 await q("INSERT INTO core.tenants(id,slug,display_name) VALUES($1,$2,'Lifecycle test')",[tenant,'lifecycle-'+tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,brand_name) VALUES($1,$2,'master','Lifecycle master','Lifecycle master')",[master,tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,brand_name) VALUES($1,$2,'partner','Lifecycle partner',$3,'Lifecycle partner')",[partner,tenant,master]);
 for(const c of [context,other])await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,organization_type,brand_name) VALUES($1,$2,'organization','Lifecycle space',$3,'condominium','Lifecycle space')",[c,tenant,partner]);
 for(const p of [person,guest])await q("INSERT INTO ops.people(id,tenant_id,context_id,name,status) VALUES($1,$2,$3,'Lifecycle person','active')",[p,tenant,context]);
 await q("UPDATE ops.people SET person_kind='visitor',valid_from=date_trunc('milliseconds',now()-interval '2 hours'),valid_until=date_trunc('milliseconds',now()-interval '1 hour') WHERE id=$1",[guest]);
 await q("INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) VALUES($1,$2,$3,'Lifecycle room','active')",[place,tenant,context]);
 await q("INSERT INTO community.locations(id,tenant_id,context_id,kind) VALUES($1,$2,$3,'room')",[place,tenant,context]);
 await q("INSERT INTO community.access_points(id,tenant_id,context_id,name) VALUES($1,$2,$3,'Lifecycle door')",[point,tenant,context]);
 await q(`INSERT INTO community.visits(id,tenant_id,context_id,location_id,responsible_person_id,visitor_person_id,visitor_name,token_hash,token_expires_at,starts_at,ends_at,status,token_consumed_at,registration_request_hash)
 SELECT $1,$2,$3,$4,$5,$6,'Lifecycle guest',$7,valid_until,valid_from,valid_until,'registered',valid_from,$7 FROM ops.people WHERE id=$6`,[visit,tenant,context,place,person,guest,'a'.repeat(64)]);
 await q("INSERT INTO core.visit_invitation_registry VALUES($1,$2,$3,$4)",['a'.repeat(64),tenant,context,visit]);
 await q(`INSERT INTO community.access_authorizations(id,tenant_id,context_id,person_id,access_point_id,visit_id,valid_from,valid_until,desired_state,observed_state)
 SELECT $1,$2,$3,$4,$5,$6,valid_from,valid_until,'enabled','enabled' FROM ops.people WHERE id=$4`,[auth,tenant,context,guest,point,visit]);
 await q("INSERT INTO community.access_tasks(id,tenant_id,context_id,authorization_id,revision,operation) VALUES($1,$2,$3,$4,1,'apply')",[task,tenant,context,auth]);
 await q(`INSERT INTO community.reservations(id,tenant_id,context_id,location_id,person_id,starts_at,ends_at,people_count,status) VALUES($1,$2,$3,$4,$5,date_trunc('milliseconds',now()-interval '2 hours'),date_trunc('milliseconds',now()-interval '1 hour'),1,'confirmed')`,[booking,tenant,context,place,person]);
 await q('SET LOCAL ROLE noduos_app');
 const run=async()=> (await q('SELECT community.maintain_lifecycle() AS result')).rows[0].result;
 await run();await q('RESET ROLE');
 assert.equal((await q('SELECT status FROM community.visits WHERE id=$1',[visit])).rows[0].status,'expired');
 assert.equal((await q('SELECT status FROM community.reservations WHERE id=$1',[booking])).rows[0].status,'expired');
 assert.equal((await q('SELECT status FROM ops.people WHERE id=$1',[guest])).rows[0].status,'inactive');
 assert.equal((await q('SELECT status FROM ops.people WHERE id=$1',[person])).rows[0].status,'active');
 const state=(await q('SELECT desired_state,observed_state,revision FROM community.access_authorizations WHERE id=$1',[auth])).rows[0];
 assert.equal(state.desired_state,'revoked');assert.equal(state.observed_state,'enabled');assert.equal(Number(state.revision),2);
 assert.equal((await q('SELECT state FROM community.access_tasks WHERE id=$1',[task])).rows[0].state,'superseded');
 assert.equal((await q("SELECT count(*)::int AS n FROM community.access_tasks WHERE authorization_id=$1 AND revision=2 AND operation='revoke' AND state='pending'",[auth])).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM core.visit_invitation_registry WHERE visit_id=$1',[visit])).rows[0].n,0);
 await q('SET LOCAL ROLE noduos_app');const repeat=await run();assert.equal(repeat.visitsExpired,0);assert.equal(repeat.reservationsExpired,0);await q('RESET ROLE');
 assert.equal((await q("SELECT count(*)::int AS n FROM core.audit_log WHERE resource_id=$1 AND action='community.lifecycle.expired'",[visit])).rows[0].n,1);
 // Cancellation uses the same transactional closure, without faking a removal.
 await q("UPDATE community.visits SET status='registered' WHERE id=$1",[visit]);
 await q("UPDATE community.visits SET status='cancelled' WHERE id=$1",[visit]);
 assert.equal((await q('SELECT revision FROM community.access_authorizations WHERE id=$1',[auth])).rows[0].revision,'2');
 // A runtime client cannot use this maintenance entry point to grant anything.
 await q('SET LOCAL ROLE noduos_app');await q('SAVEPOINT restricted');
 try{await q("UPDATE community.access_authorizations SET desired_state='enabled' WHERE id=$1",[auth]);assert.fail('Runtime must not grant access');}catch(e){assert.equal(e.code,'42501');}finally{await q('ROLLBACK TO SAVEPOINT restricted');}
 console.log('PASS: expiration, registered visits, reservations, scoped guest retirement, durable revocation, stale-task supersession, unchanged observed hardware state, repeat safety and runtime ACL. All fixtures rolled back.');
}finally{await q('ROLLBACK');await db.end();}
