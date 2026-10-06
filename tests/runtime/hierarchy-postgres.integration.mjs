import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import pg from 'pg';
const database='noduos_restore_hierarchy_20261006';
const db=new pg.Client({host:'/var/run/postgresql',user:'postgres',database});
await db.connect();
let checks=0;const pass=(value,message)=>{assert.ok(value,message);checks++;};
const tenant=randomUUID(),foreignTenant=randomUUID(),master=randomUUID(),foreignMaster=randomUUID(),actor=randomUUID(),limited=randomUUID(),viewer=randomUUID(),partner=randomUUID(),sibling=randomUUID(),org=randomUUID(),org2=randomUUID();
const q=(sql,values=[])=>db.query(sql,values);
async function scope(context,user=actor,tenantId=tenant){await q('SELECT set_config(\'app.tenant_id\',$1,true),set_config(\'app.context_id\',$2,true),set_config(\'app.user_id\',$3,true)',[tenantId,context,user]);}
async function denied(operation,code='42501'){await q('SAVEPOINT negative_case');try{await operation();assert.fail('Expected denial');}catch(error){assert.equal(error.code,code);checks++;}finally{await q('ROLLBACK TO SAVEPOINT negative_case');await q('RELEASE SAVEPOINT negative_case');}}
async function provision(id,name,type=null,color=null,modules=['condo.management','condo.network']){return (await q('SELECT core.provision_child($1,$2,$3,$4,$5,$6) AS result',[id,name,type,color,modules,randomUUID()])).rows[0].result;}
async function brand(){return (await q('SELECT core.effective_brand() AS result')).rows[0].result;}
async function save(name,color,version=1){return (await q('SELECT core.save_context_brand($1,$2,$3,$4) AS result',[name,color,version,randomUUID()])).rows[0].result;}
try{
 await q('BEGIN');
 await q("INSERT INTO core.tenants(id,slug,display_name) VALUES($1,$2,'Synthetic tenant'),($3,$4,'Foreign synthetic tenant')",[tenant,'test-'+tenant,foreignTenant,'test-'+foreignTenant]);
 for(const id of [actor,limited,viewer])await q("INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params) VALUES($1,$2,'Synthetic actor',$3,$4,'{}')",[id,id+'@example.invalid','0'.repeat(32),'0'.repeat(128)]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,brand_name,brand_color) VALUES($1,$2,'master','Synthetic Master','Synthetic Master','#2563EB'),($3,$4,'master','Foreign Master','Foreign Master','#ffffff')",[master,tenant,foreignMaster,foreignTenant]);
 await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES($1,$2,$3,$4,'owner')",[randomUUID(),actor,tenant,master]);
 for(const module of ['condo.management','condo.network'])await q('INSERT INTO core.module_entitlements(tenant_id,context_id,module_id,enabled) VALUES($1,$2,$3,true)',[tenant,master,module]);
 await q('SET LOCAL ROLE noduos_app');await scope(master);
 pass((await provision(partner,'Partner A')).kind==='partner','Master provisions partner');
 await provision(sibling,'Partner B',null,'#7C3AED');
 pass((await q('SELECT core.context_children() AS data')).rows[0].data.items.length===2,'Master sees direct children');
 await denied(()=>provision(randomUUID(),'Over license',null,null,['condo.cameras']));
 await scope(partner);pass((await brand()).primary_color==='#2563EB','Partner inherits master');
 await provision(org,'Client A','coworking');await provision(org2,'Client B','school');
 await scope(org);pass((await brand()).primary_color==='#2563EB','Client inherits through partner');
 pass((await q('SELECT name FROM ops.condominiums')).rows.length===1,'RLS limits operational clients to current context');
 await denied(()=>provision(randomUUID(),'Invalid grandchild','business'));
 await save('Client A','#B45337');
 await scope(partner);await save('Partner A','#334155');
 await scope(org);pass((await brand()).primary_color==='#B45337','Client override survives parent change');
 await save('Client A',null,2);pass((await brand()).primary_color==='#334155','Reset override resumes inheritance');
 await denied(()=>save('Stale','#ffffff',1),'40001');
 await scope(org2);pass((await brand()).primary_color==='#334155','Unmodified sibling tracks parent');
 await scope(sibling);pass((await brand()).primary_color==='#7C3AED','Other partner unaffected');
 await q('RESET ROLE');
 await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES($1,$2,$3,$4,'admin'),($5,$6,$3,$7,'viewer')",[randomUUID(),limited,tenant,partner,randomUUID(),viewer,org]);
 await q('SET LOCAL ROLE noduos_app');await scope(sibling,limited);await denied(()=>brand());
 await scope(foreignMaster,actor);await denied(()=>brand());
 await scope(org,viewer);pass((await brand()).primary_color==='#334155','Read-only client user sees resolved identity');await denied(()=>save('Forbidden','#ffffff',3));
 await denied(()=>q('SELECT core.context_children()'));
 await scope(partner,limited);const ownClient=randomUUID();await provision(ownClient,'Limited actor client','business');
 const session=randomUUID(),oldHash=randomBytes(32).toString('hex'),newHash=randomBytes(32).toString('hex'),nextRefresh=randomBytes(32).toString('hex');
 await q("INSERT INTO core.user_sessions(id,user_id,tenant_id,context_id,access_token_hash,refresh_token_hash,access_expires_at,refresh_expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '1 hour',now()+interval '1 day')",[session,limited,tenant,partner,oldHash,randomBytes(32).toString('hex')]);
 const switchTo=target=>q('SELECT core.switch_context($1,$2,$3,$4,$5,900,3600,$6)',[session,target,oldHash,newHash,nextRefresh,randomUUID()]);
 await denied(()=>switchTo(org));await denied(()=>switchTo(foreignMaster));
 await switchTo(ownClient);checks++;
 pass((await q("SELECT * FROM core.get_session($1,'access')",[oldHash])).rows.length===0,'Switch revokes old access token');
 pass((await q("SELECT * FROM core.get_session($1,'access')",[newHash])).rows[0].context_id===ownClient,'Switch issues target-scoped session');
 await denied(()=>switchTo(ownClient));
 await q('RESET ROLE');await q("UPDATE core.module_entitlements SET enabled=false WHERE tenant_id=$1 AND context_id=$2 AND module_id='condo.network'",[tenant,master]);
 await q('SET LOCAL ROLE noduos_app');await scope(ownClient,limited);
 pass(!(await q('SELECT * FROM core.effective_modules()')).rows.some(row=>row.module_id==='condo.network'),'Parent license revocation propagates');
 await q('RESET ROLE');await q("UPDATE core.contexts SET status='suspended' WHERE id=$1",[partner]);await q('SET LOCAL ROLE noduos_app');
 await denied(()=>brand());
 await q('RESET ROLE');await denied(()=>q('UPDATE core.contexts SET parent_id=$1 WHERE id=$2',[org,partner]),'23514');
}finally{await q('ROLLBACK');await db.end();}
console.log(`PASS: ${checks} hierarchy/brand/RLS assertions; synthetic rows rolled back`);
