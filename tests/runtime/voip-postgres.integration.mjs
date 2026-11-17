import assert from 'node:assert/strict';
import {randomUUID as id} from 'node:crypto';
import pg from 'pg';
import {voipHandler,voipEnabled} from '../../modules/condo-voip/runtime.mjs';
import {executeIdempotent} from '../../apps/api/src/idempotency.mjs';
import {hierarchyHandler} from '../../apps/api/src/hierarchy.mjs';
if(process.env.PGDATABASE!=='noduos_voip_stage_20261030')throw Error('Disposable VoIP database required');
const db=new pg.Client({host:'/var/run/postgresql',user:'postgres',database:process.env.PGDATABASE});await db.connect();
const q=(s,a=[])=>db.query(s,a);
const tenant=id(),master=id(),partner=id(),space=id(),other=id(),manager=id(),viewer=id(),person=id(),unit=id(),foreignUnit=id();
const scope=async(c,u=manager)=>q("SELECT set_config('app.tenant_id',$1,true),set_config('app.context_id',$2,true),set_config('app.user_id',$3,true)",[tenant,c,u]);
async function denied(sql,args=[],codes=['42501']){await q('SAVEPOINT denied');try{await q(sql,args);assert.fail('Expected denial');}catch(e){if(e.code==='ERR_ASSERTION')throw e;assert.ok(codes.includes(e.code),e.message);}finally{await q('ROLLBACK TO SAVEPOINT denied');}}
let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++;};
try{
 await q('BEGIN');
 await q("INSERT INTO core.tenants(id,slug,display_name) VALUES($1,$2,'VoIP isolated test')",[tenant,'voip-'+tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,brand_name) VALUES($1,$2,'master','VoIP master','VoIP')",[master,tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,brand_name) VALUES($1,$2,'partner','VoIP partner',$3,'VoIP')",[partner,tenant,master]);
 for(const c of [space,other])await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,organization_type,brand_name) VALUES($1,$2,'organization','VoIP client',$3,'condominium','VoIP')",[c,tenant,partner]);
 for(const u of [manager,viewer])await q("INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params) VALUES($1,$2,'VoIP fixture',$3,$4,'{}')",[u,u+'@example.invalid','a'.repeat(32),'b'.repeat(128)]);
 for(const c of [master,partner,space,other])await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES($1,$2,$3,$4,'owner')",[id(),manager,tenant,c]);
 await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES($1,$2,$3,$4,'viewer')",[id(),viewer,tenant,space]);
 for(const [u,c] of [[unit,space],[foreignUnit,other]]){await q("INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) VALUES($1,$2,$3,'Unit test','active')",[u,tenant,c]);await q("INSERT INTO community.locations(id,tenant_id,context_id,kind) VALUES($1,$2,$3,'unit')",[u,tenant,c]);}
 await q("INSERT INTO ops.people(id,tenant_id,context_id,name,email,status) VALUES($1,$2,$3,'Resident test',$4,'active')",[person,tenant,space,person+'@example.invalid']);
 await q("INSERT INTO core.module_entitlements(tenant_id,context_id,module_id,enabled) VALUES($1,$2,'condo.voip',true)",[tenant,master]);
 await q('SET LOCAL ROLE noduos_app');await scope(space);
 await q('SELECT core.save_person_profile($1,$2)',[person,{kind:'resident',unitId:unit,spaceIds:[unit],validFrom:null,validUntil:null}]);
 await q('SELECT core.ensure_person_portal($1,$2,$3,$4,$5)',[person,'c'.repeat(32),'d'.repeat(128),'{}',id()]);
 check(await voipEnabled(db),false);
 await scope(master);
 const license=async(child,enabled,rev)=>(await q('SELECT voip.child_license($1,$2,$3,$4) AS data',[child,enabled,rev,id()])).rows[0].data;
 check((await license(partner,null,null)).enabled,false);
 check((await license(partner,true,0)).effective,true);
 await denied('SELECT voip.child_license($1,true,0,$2)',[partner,id()],['40001']);
 await denied('SELECT voip.child_license($1,true,0,$2)',[space,id()]);
 await scope(partner);check((await license(space,true,0)).effective,true);
 await scope(other);check(await voipEnabled(db),false);
 await scope(space);check(await voipEnabled(db),true);
 const session={tenantId:tenant,contextId:space,userId:manager,capabilities:['condo.voip.read','condo.voip.write']};
 const fail=(status,code,message)=>{throw Object.assign(Error(message),{status,code});};
 let sent;
 const handler=voipHandler({
  withTenant:async(s,fn)=>{await q('SAVEPOINT request');try{await scope(s.contextId,s.userId);const result=await fn(db);await q('RELEASE SAVEPOINT request');return result;}catch(e){await q('ROLLBACK TO SAVEPOINT request');throw e;}},
  readJson:async r=>r.body,send:(_r,status,body)=>{sent={status,body};},fail,randomUUID:id,
  idempotent:(c,r,s,o,input,fn)=>executeIdempotent(c,r.headers['idempotency-key'],s,o,input,fn),
  audit:(c,s,a,t,r,cid,m)=>c.query('INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[s.tenantId,s.contextId,s.userId,a,t,r,cid,m]),
  sameOrigin:r=>{if(r.headers['x-noduos-csrf']!=='1')fail(403,'CSRF_REJECTED','Denied');},
  requireCapability:(s,c)=>{if(!s.capabilities.includes(c))fail(403,'AUTHORIZATION_DENIED','Denied');},pilotRoutes:async()=>[{extension:'1009'}]
 });
 const body={name:'Unit test',unitId:unit,personId:person,dialCode:'101',mobile:'+55 (83) 99834-1498'};
 const createKey='voip-test-'+id();
 const request=async(path,method='GET',data=null,key='voip-test-'+id(),s=session)=>{sent=null;await handler({method,body:data,headers:{'x-noduos-csrf':'1','idempotency-key':key}},{},{pathname:path},s,id());return sent;};
 let result=await request('/v1/voip/extensions','POST',body,createKey);check(result.status,201);const registration=result.body;
 check(registration.status,'pending');check(Object.hasOwn(registration,'mobile'),false);
 check((await request('/v1/voip/extensions','POST',body,createKey)).body.id,registration.id);
 await assert.rejects(request('/v1/voip/extensions','POST',body),{code:'VOIP_DIAL_CONFLICT'});checks++;
 await assert.rejects(request('/v1/voip/extensions','POST',{...body,unitId:foreignUnit,dialCode:'102'}),{code:'VOIP_RECIPIENT_DENIED'});checks++;
 await assert.rejects(request('/v1/voip/extensions','POST',{...body,dialCode:'1009'}),{code:'VOIP_DIAL_CONFLICT'});checks++;
 check((await request('/v1/voip')).body.pending.length,1);
 check((await request('/v1/voip/options')).body.people[0].id,person);
 await scope(other);check((await q('SELECT * FROM voip.extension_requests')).rowCount,0);
 await scope(space,viewer);check((await q('SELECT * FROM voip.extension_requests')).rowCount,1);
 await denied("INSERT INTO voip.extension_requests(id,tenant_id,context_id,unit_id,person_id,display_name,dial_code,mobile,created_by) VALUES($1,$2,$3,$4,$5,'Invalid','102','83998341498',$6)",[id(),tenant,space,unit,person,viewer]);
 await scope(space);check((await request('/v1/voip/extensions/'+registration.id+'/cancel','POST',{version:1})).body.status,'cancelled');
 check((await request('/v1/voip/extensions','POST',body)).status,201);
 await scope(master);check((await license(partner,false,1)).effective,false);
 await scope(space);check(await voipEnabled(db),false);check((await q('SELECT * FROM voip.extension_requests')).rowCount,0);
 await assert.rejects(request('/v1/voip'),{code:'MODULE_DISABLED'});checks++;
 await scope(partner);check((await license(space,null,null)).parentLicensed,false);
 await denied('SELECT voip.child_license($1,true,1,$2)',[space,id()]);
 check((await license(space,false,1)).enabled,false);
 await scope(master);await license(partner,true,2);
 await scope(space);check(await voipEnabled(db),false);
 await scope(partner);await license(space,true,2);
 await scope(space);check(await voipEnabled(db),true);
 await q('RESET ROLE');await q("UPDATE ops.spaces SET status='archived' WHERE id=$1",[unit]);await q('SET LOCAL ROLE noduos_app');await scope(space);
 await denied("UPDATE voip.extension_requests SET mobile='83990000000' WHERE status='pending'");
 await q('RESET ROLE');await q("UPDATE ops.spaces SET status='active' WHERE id=$1",[unit]);await q('SET LOCAL ROLE noduos_app');await scope(partner);
 const before=(await q('SELECT core.context_children() AS data')).rows[0].data.items.find(r=>r.id===space);
 const h=hierarchyHandler({withTenant:async(s,fn)=>{await q('SAVEPOINT hierarchy');try{await scope(s.contextId,s.userId);const result=await fn(db);await q('RELEASE SAVEPOINT hierarchy');return result;}catch(e){await q('ROLLBACK TO SAVEPOINT hierarchy');throw e;}},readJson:async r=>r.body,send:(_r,status,body)=>{sent={status,body};},fail,idempotent:(c,r,s,o,input,fn)=>executeIdempotent(c,r.headers['idempotency-key'],s,o,input,fn),commercialModules:['condo.voip'],hashPassword:()=>{throw Error('Credential must be untouched');}});
 const edit=async(revision)=>h({method:'PATCH',headers:{'x-noduos-csrf':'1','idempotency-key':'voip-edit-'+id()},body:{...before,name:'Edited VoIP fixture',voipEnabled:false,voipRevision:revision}},{},{pathname:'/v1/hierarchy/'+space},{...session,contextId:partner},id());
 await assert.rejects(edit(0),{code:'VERSION_CONFLICT'});checks++;
 const unchanged=(await q('SELECT core.context_children() AS data')).rows[0].data.items.find(r=>r.id===space);check(unchanged.version,before.version);check(unchanged.name,before.name);
 await edit(3);check(sent.status,200);check((await license(space,null,null)).enabled,false);
 console.log('PASS PostgreSQL: '+checks+' assertions; licensing chain, optimistic revision, foreign context, RLS, role, real API request/replay/conflict/cancellation, audit and revocation. Fixtures rolled back.');
}finally{await q('ROLLBACK');await db.end();}
