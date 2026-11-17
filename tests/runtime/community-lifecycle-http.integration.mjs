import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import http from 'node:http';
import pg from 'pg';
import {hashPassword} from '../../apps/api/src/security.mjs';
const database=process.env.PGDATABASE;
if(database!=='noduos_lifecycle_test_20261021')throw Error('Disposable lifecycle database required');
const db=new pg.Client({host:'/var/run/postgresql',user:'postgres',database});await db.connect();
const q=(s,a=[])=>db.query(s,a),id=()=>randomUUID(),tenant=id(),master=id(),partner=id(),context=id(),manager=id(),unit=id(),email=manager+'@example.invalid',password='Qa!'+randomBytes(18).toString('hex');
const children=[];let logs='';
async function api(path,{token,body,key,method=body?'POST':'GET'}={}){
 return new Promise((resolve,reject)=>{const r=http.request({host:'127.0.0.1',port:14125,path,method,headers:{...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json','x-noduos-csrf':'1',...(key?{'idempotency-key':key}:{})}},response=>{let raw='';response.on('data',b=>raw+=b);response.on('end',()=>resolve({status:response.statusCode,body:raw?JSON.parse(raw):{}}));});r.on('error',reject);r.end(body?JSON.stringify(body):undefined);});
}
const env={PATH:process.env.PATH,DATABASE_URL:`postgresql://postgres@localhost/${database}?host=/var/run/postgresql&options=-c%20role%3Dnoduos_app`,NODUOS_API_HOST:'127.0.0.1',NODUOS_API_PORT:'14125',NODUOS_COOKIE_SECURE:'0',DEVICE_SECRET_KEY:randomBytes(32).toString('base64'),PERSON_PHOTO_DIR:'/tmp/nodeos-lifecycle-photos',DEVICE_SECRET_DIR:'/tmp/nodeos-lifecycle-no-hardware',COMMUNITY_ENABLED:'1',COMMUNITY_INVITE_KEY:randomBytes(32).toString('hex')};
function start(file){const child=spawn(process.execPath,[file],{cwd:process.cwd(),env,stdio:['ignore','pipe','pipe']});children.push(child);child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);return child;}
async function stop(child){if(child.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}}
try{
 const cred=await hashPassword(password);
 await q("INSERT INTO core.tenants(id,slug,display_name) VALUES($1,$2,'Lifecycle HTTP')",[tenant,'life-http-'+tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name) VALUES($1,$2,'master','QA Master')",[master,tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id) VALUES($1,$2,'partner','QA Partner',$3)",[partner,tenant,master]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,organization_type) VALUES($1,$2,'organization','QA Condomínio',$3,'condominium')",[context,tenant,partner]);
 await q("INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params) VALUES($1,$2,'QA Gestor',$3,$4,$5)",[manager,email,cred.salt,cred.hash,JSON.stringify(cred.params)]);
 await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES($1,$2,$3,$4,'owner')",[id(),manager,tenant,context]);
 for(const c of [master,partner,context])for(const module of ['condo.management','condo.residents','condo.visitors','condo.reservations'])await q('INSERT INTO core.module_entitlements(tenant_id,context_id,module_id,enabled) VALUES($1,$2,$3,true)',[tenant,c,module]);
 await q("INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) VALUES($1,$2,$3,'Apartamento 101','active')",[unit,tenant,context]);
 await q("INSERT INTO community.locations(id,tenant_id,context_id,kind) VALUES($1,$2,$3,'unit')",[unit,tenant,context]);
 start('apps/api/src/server.mjs');
 for(let i=0;i<70;i++){try{if((await api('/health')).status===200)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const login=await api('/v1/auth/login',{body:{email,password}});assert.equal(login.status,200,JSON.stringify(login.body));const token=login.body.accessToken;
 const personEmail=id()+'@example.invalid';
 const created=await api('/v1/people',{token,key:id(),body:{name:'QA Morador',email:personEmail,deviceIds:[],profile:{kind:'resident',unitId:unit,validity:'permanent',validFrom:null,validUntil:null,spaceIds:[unit]}}});
 assert.equal(created.status,201,JSON.stringify(created.body));
 const assignment=(await q('SELECT * FROM community.assignments WHERE person_id=$1',[created.body.id])).rows[0];
 await q('UPDATE community.assignments SET can_invite=true WHERE id=$1',[assignment.id]);
 await q("INSERT INTO community.policies(id,tenant_id,context_id,role_id,location_id,action,effect) VALUES($1,$2,$3,$4,$5,'invite','allow')",[id(),tenant,context,assignment.role_id,unit]);
 const ownLogin=await api('/v1/auth/login',{body:{email:personEmail,password:created.body.portalAccount.password}});assert.equal(ownLogin.status,200);const own=ownLogin.body.accessToken;
 assert.equal((await api('/v1/community/me/options',{token:own})).body.items[0].canInvite,true);
 const startAt=new Date(Date.now()+60000).toISOString(),end=new Date(Date.now()+3600000).toISOString();
 const invite=await api('/v1/community/me/visits',{token:own,key:id(),body:{locationId:unit,visitorName:'QA Visitante',start:startAt,end,tokenExpiresAt:end}});assert.equal(invite.status,201,JSON.stringify(invite.body));
 const secret=invite.body.activationPath.split('#convite=')[1],key=id(),registration={token:secret,name:'QA Visitante',contact:'Teste isolado'};
 const registered=await api('/v1/community/visit/register',{key,body:registration});assert.equal(registered.status,200,JSON.stringify(registered.body));
 assert.equal((await api('/v1/community/visit/register',{key,body:registration})).status,200);
 const visit=(await q('SELECT * FROM community.visits WHERE id=$1',[invite.body.id])).rows[0];
 const guest=(await q('SELECT person_kind,valid_from,valid_until FROM ops.people WHERE id=$1',[visit.visitor_person_id])).rows[0];assert.equal(guest.person_kind,'visitor');assert.equal(guest.valid_until.toISOString(),end);
 const cancelled=await api(`/v1/community/me/visits/${visit.id}/cancel`,{token:own,key:id(),body:{}});assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));
 assert.equal((await q('SELECT status FROM ops.people WHERE id=$1',[visit.visitor_person_id])).rows[0].status,'inactive');
 assert.equal((await api('/v1/community/visit/register',{key,body:registration})).status,403);
 const list=await api('/v1/community/me/visits',{token:own});assert.equal(list.body.items[0].status,'cancelled');
 // Persist a due invitation while the worker is stopped, then prove startup
 // recovery. Restart once more to verify it cannot duplicate the audit event.
 const expired=id();await q(`INSERT INTO community.visits(id,tenant_id,context_id,location_id,responsible_person_id,visitor_name,token_hash,token_expires_at,starts_at,ends_at,status) VALUES($1,$2,$3,$4,$5,'QA Due',$6,date_trunc('milliseconds',now()-interval '1 minute'),date_trunc('milliseconds',now()-interval '1 hour'),date_trunc('milliseconds',now()+interval '1 hour'),'invited')`,[expired,tenant,context,unit,created.body.id,randomBytes(32).toString('hex')]);
 const worker=start('apps/api/src/community-lifecycle-worker.mjs');
 for(let i=0;i<80;i++){if((await q('SELECT status FROM community.visits WHERE id=$1',[expired])).rows[0].status==='expired')break;await new Promise(r=>setTimeout(r,100));}
 assert.equal((await q('SELECT status FROM community.visits WHERE id=$1',[expired])).rows[0].status,'expired');await stop(worker);
 const restarted=start('apps/api/src/community-lifecycle-worker.mjs');await new Promise(r=>setTimeout(r,800));await stop(restarted);
 assert.equal((await q("SELECT count(*)::int n FROM core.audit_log WHERE resource_id=$1 AND action='community.lifecycle.expired'",[expired])).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int n FROM community.access_authorizations WHERE tenant_id=$1',[tenant])).rows[0].n,0);
 console.log('PASS: real isolated HTTP: manager creates resident/account, authorized resident creates invitation, public guest registration/replay, typed bounded person, registered cancellation, invalidated link, own list and separate worker restart with exactly one expiry audit. No hardware requested.');
}catch(error){console.error(logs.split('\n').filter(s=>s.includes('request_failed')).join('\n'));throw error;}
finally{for(const child of children)await stop(child);await db.end();}
