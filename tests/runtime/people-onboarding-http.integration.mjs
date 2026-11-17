import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import http from 'node:http';
import pg from 'pg';
import {hashPassword} from '../../apps/api/src/security.mjs';
const database=process.env.PGDATABASE;
if(database!=='noduos_people_test_20261021')throw Error('Disposable test database required');
const db=new pg.Client({host:'/var/run/postgresql',user:'postgres',database});await db.connect();
const q=(sql,args=[])=>db.query(sql,args),uid=()=>randomUUID();
const tenant=uid(),master=uid(),partner=uid(),context=uid(),manager=uid(),unit=uid(),reception=uid();
const email=manager+'@example.invalid',managerPassword='Qa!'+randomBytes(18).toString('hex');let child,logs='';
let clientNumber=1;
async function api(path,{access,method='GET',body,key}={}){
 // Distinct loopback clients model different people without weakening the
 // production login limiter. No forwarded-IP header or runtime bypass exists.
 const localAddress=path==='/v1/auth/login'?'127.0.0.'+(++clientNumber):'127.0.0.1';
 return new Promise((resolve,reject)=>{const req=http.request({host:'127.0.0.1',port:14124,path,method,localAddress,headers:{...(access?{authorization:'Bearer '+access}:{}),'content-type':'application/json','x-noduos-csrf':'1',...(key?{'idempotency-key':key}:{})}},r=>{let raw='';r.on('data',b=>{raw+=b;});r.on('end',()=>resolve({status:r.statusCode,body:raw?JSON.parse(raw):{}}));});req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));});
}
try{
 const credential=await hashPassword(managerPassword);
 await q('BEGIN');await q("INSERT INTO core.tenants(id,slug,display_name) VALUES($1,$2,'QA People HTTP')",[tenant,'qa-people-'+tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name) VALUES($1,$2,'master','QA Master')",[master,tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id) VALUES($1,$2,'partner','QA Partner',$3)",[partner,tenant,master]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,organization_type) VALUES($1,$2,'organization','QA Condomínio',$3,'condominium')",[context,tenant,partner]);
 await q("INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params) VALUES($1,$2,'QA Gestor',$3,$4,$5)",[manager,email,credential.salt,credential.hash,JSON.stringify(credential.params)]);
 await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES($1,$2,$3,$4,'owner')",[uid(),manager,tenant,context]);
 for(const [id,name,kind] of [[unit,'Apartamento 101','unit'],[reception,'Recepção','shared_area']]){await q("INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) VALUES($1,$2,$3,$4,'active')",[id,tenant,context,name]);await q('INSERT INTO community.locations(id,tenant_id,context_id,kind) VALUES($1,$2,$3,$4)',[id,tenant,context,kind]);}await q('COMMIT');
 child=spawn(process.execPath,['apps/api/src/server.mjs'],{cwd:process.cwd(),env:{PATH:process.env.PATH,DATABASE_URL:`postgresql://postgres@localhost/${database}?host=/var/run/postgresql&options=-c%20role%3Dnoduos_app`,NODUOS_API_HOST:'127.0.0.1',NODUOS_API_PORT:'14124',NODUOS_COOKIE_SECURE:'0',DEVICE_SECRET_KEY:randomBytes(32).toString('base64'),PERSON_PHOTO_DIR:'/tmp/nodeos-people-test-photos',DEVICE_SECRET_DIR:'/tmp/nodeos-people-no-real-secrets',COMMUNITY_ENABLED:'0'},stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',b=>{logs+=b;});child.stderr.on('data',b=>{logs+=b;});
 for(let i=0;i<60;i++){if(child.exitCode!==null)throw Error('Isolated API exited: '+logs);try{if((await api('/health')).status===200)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const login=await api('/v1/auth/login',{method:'POST',body:{email,password:managerPassword}});assert.equal(login.status,200,JSON.stringify(login.body));const access=login.body.accessToken;
 const inventory=await api('/v1/people/access-spaces',{access});assert.equal(inventory.status,200);assert.equal(inventory.body.items.length,2);
 const people=[];
 for(const kind of ['resident','visitor','provider']){
  const start=new Date(Date.now()-60000).toISOString(),end=new Date(Date.now()+3600000).toISOString();
  const body={name:'QA '+kind,email:uid()+'@example.invalid',deviceIds:[],profile:{kind,unitId:kind==='resident'?unit:null,validity:kind==='resident'?'permanent':'period',validFrom:kind==='resident'?null:start,validUntil:kind==='resident'?null:end,spaceIds:[unit,reception]}};
  const key='people-http-'+uid(),created=await api('/v1/people',{access,method:'POST',body,key});assert.equal(created.status,201,JSON.stringify(created.body));assert.ok(created.body.portalAccount.password);assert.ok(!JSON.stringify(created.body).includes('sealedPassword'));
  const replay=await api('/v1/people',{access,method:'POST',body,key});assert.equal(replay.status,201);assert.equal(replay.body.id,created.body.id);assert.equal(replay.body.portalAccount.password,created.body.portalAccount.password);
  const rows=await q('SELECT response_body FROM core.idempotency_keys WHERE tenant_id=$1 AND idempotency_key=$2',[tenant,key]);assert.ok(!JSON.stringify(rows.rows).includes(created.body.portalAccount.password));
  const personLogin=await api('/v1/auth/login',{method:'POST',body:{email:body.email,password:created.body.portalAccount.password}});assert.equal(personLogin.status,200,JSON.stringify(personLogin.body));assert.equal(personLogin.body.user.role,'end_user');assert.equal(personLogin.body.user.passwordChangeSuggested,true);
  const personal=personLogin.body.accessToken;const own=await api('/v1/portal/me',{access:personal});assert.equal(own.status,200);assert.equal(own.body.person.id,created.body.id);assert.equal(own.body.profile.kind,kind);assert.equal(own.body.profile.spaces.length,2);
  for(const path of ['/v1/people','/v1/people/access-spaces','/v1/overview','/v1/network/tunnels'])assert.equal((await api(path,{access:personal})).status,403);
  const changed='Personal!'+randomBytes(16).toString('hex');
  const first=await api('/v1/auth/person-first-access',{access:personal,method:'POST',body:kind==='resident'?{action:'change',password:changed,confirmation:changed}:{action:'keep'}});assert.equal(first.status,200,JSON.stringify(first.body));assert.equal(first.body.user.passwordChangeSuggested,false);
  if(kind==='resident'){
   assert.equal((await api('/v1/auth/login',{method:'POST',body:{email:body.email,password:created.body.portalAccount.password}})).status,401);
   assert.equal((await api('/v1/auth/login',{method:'POST',body:{email:body.email,password:changed}})).status,200);
  }
  if(kind!=='resident'){
   await q("UPDATE ops.people SET valid_from=now()-interval '2 hours',valid_until=now()-interval '1 hour' WHERE id=$1 AND tenant_id=$2",[created.body.id,tenant]);
   assert.equal((await api('/v1/auth/me',{access:personal})).status,401);assert.equal((await api('/v1/auth/login',{method:'POST',body:{email:body.email,password:created.body.portalAccount.password}})).status,403);
  }
  people.push(created.body.id);
 }
 const list=await api('/v1/people',{access});assert.deepEqual(list.body.items.map(p=>p.profile.kind).sort(),['provider','resident','visitor']);
 for(const id of people){const removed=await api('/v1/people/'+id,{access,method:'DELETE',key:'qa-remove-'+uid()});assert.equal(removed.status,200,JSON.stringify(removed.body));assert.equal((await q('SELECT * FROM community.assignments WHERE person_id=$1',[id])).rowCount,0);assert.equal((await q('SELECT * FROM ops.person_account_links WHERE person_id=$1',[id])).rowCount,0);}
 console.log('PASS: isolated real API: 3 person kinds, automatic accounts, receipt replay without plaintext storage, login, optional password keep/change, filtered identity, scoped portal, enforced expiry and cleanup. No equipment selected or called.');
}catch(e){console.error(logs.split('\n').filter(x=>x.includes('request_failed')).join('\n'));throw e;}finally{
 if(child&&child.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}await db.end();
}
