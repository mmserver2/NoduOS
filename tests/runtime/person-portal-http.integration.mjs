import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import pg from 'pg';
import {hashPassword,token} from '../../apps/api/src/security.mjs';
const database=process.env.PGDATABASE;
if(database!=='noduos_evolution_test_20261016')throw new Error('Isolated database required');
const db=new pg.Client({host:'/var/run/postgresql',user:'postgres',database});await db.connect();
const q=(sql,args=[])=>db.query(sql,args);
const tenant=randomUUID(),master=randomUUID(),partner=randomUUID(),space=randomUUID(),manager=randomUUID();
const managerEmail=manager+'@example.invalid',personEmail=randomUUID()+'@example.invalid';
const password=`Portal-${token(24)}-A7!`,managerPassword=`Manager-${token(24)}-A7!`;
let child;
async function api(path,{access,body,method='GET'}={}){
 const r=await fetch('http://127.0.0.1:14123'+path,{method,headers:{...(access?{authorization:'Bearer '+access}:{}),'content-type':'application/json','x-noduos-csrf':'1'},...(body?{body:JSON.stringify(body)}:{})});
 return {status:r.status,body:await r.json()};
}
try{
 const credential=await hashPassword(managerPassword);
 await q('BEGIN');
 await q("INSERT INTO core.tenants(id,slug,display_name) VALUES($1,$2,'Portal HTTP synthetic')",[tenant,'portal-http-'+tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,brand_name) VALUES($1,$2,'master','Portal HTTP master','Portal HTTP master')",[master,tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,brand_name) VALUES($1,$2,'partner','Portal HTTP partner',$3,'Portal HTTP partner')",[partner,tenant,master]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,organization_type,brand_name) VALUES($1,$2,'organization','Portal HTTP space',$3,'coworking','Portal HTTP brand')",[space,tenant,partner]);
 await q("INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params) VALUES($1,$2,'Portal HTTP manager',$3,$4,$5)",[manager,managerEmail,credential.salt,credential.hash,JSON.stringify(credential.params)]);
 await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES($1,$2,$3,$4,'owner')",[randomUUID(),manager,tenant,space]);await q('COMMIT');
 const databaseUrl=`postgresql://postgres@localhost/${database}?host=/var/run/postgresql&options=-c%20role%3Dnoduos_app`;
 child=spawn(process.execPath,['apps/api/src/server.mjs'],{cwd:process.cwd(),env:{PATH:process.env.PATH,DATABASE_URL:databaseUrl,NODUOS_API_HOST:'127.0.0.1',NODUOS_API_PORT:'14123',NODUOS_COOKIE_SECURE:'0'},stdio:['ignore','pipe','pipe']});
 let ready=false;
 child.stdout.on('data',()=>{});child.stderr.on('data',()=>{});
 for(let i=0;i<50;i++){if(child.exitCode!==null)throw new Error('Isolated API exited');try{ready=(await api('/health')).status===200;}catch{}if(ready)break;await new Promise(r=>setTimeout(r,100));}
 assert.ok(ready,'isolated API ready');
 const login=await api('/v1/auth/login',{method:'POST',body:{email:managerEmail,password:managerPassword}});assert.equal(login.status,200,JSON.stringify(login.body));
 const access=login.body.accessToken;
 const create=await api('/v1/people',{method:'POST',access,body:{name:'Portal HTTP person',email:personEmail,contact:'Synthetic',cpf:'',deviceIds:[]}});
 // Person creation requires an idempotency key; use the canonical contract below.
 assert.equal(create.status,400);
 const createdResponse=await fetch('http://127.0.0.1:14123/v1/people',{method:'POST',headers:{authorization:'Bearer '+access,'content-type':'application/json','idempotency-key':'portal-http-'+randomUUID()},body:JSON.stringify({name:'Portal HTTP person',email:personEmail,contact:'Synthetic',cpf:'',deviceIds:[]})});
 const created=await createdResponse.json();assert.equal(createdResponse.status,201,JSON.stringify(created));
 const invitation=await api(`/v1/people/${created.id}/portal-invitation`,{method:'POST',access,body:{}});assert.equal(invitation.status,201,JSON.stringify(invitation.body));
 const secret=new URL('http://test'+invitation.body.activationPath).hash.slice('#convite='.length);
 const activation=await api('/v1/portal/activate',{method:'POST',body:{token:secret,password,confirmation:password}});assert.equal(activation.status,200,JSON.stringify(activation.body));
 assert.equal((await api('/v1/portal/activate',{method:'POST',body:{token:secret,password,confirmation:password}})).status,403);
 const personal=await api('/v1/auth/login',{method:'POST',body:{email:personEmail,password}});assert.equal(personal.status,200,JSON.stringify(personal.body));
 assert.equal(personal.body.user.role,'end_user');assert.deepEqual(personal.body.user.capabilities,[]);
 const own=await api('/v1/portal/me',{access:personal.body.accessToken});assert.equal(own.status,200);assert.equal(own.body.person.id,created.id);assert.deepEqual(own.body.access,[]);
 for(const path of ['/v1/people','/v1/devices','/v1/network/tunnels','/v1/overview','/v1/hierarchy','/v1/audit'])assert.equal((await api(path,{access:personal.body.accessToken})).status,403,path);
 assert.equal((await api('/v1/account',{access:personal.body.accessToken})).status,200);
 assert.equal((await api('/v1/settings',{access:personal.body.accessToken})).status,200);
 assert.equal((await api('/v1/portal/me',{access})).status,403);
 console.log('PASS: real isolated API manager login -> person -> invitation -> activation -> personal login -> own portal; admin endpoints denied. No equipment selected.');
}finally{
 if(child&&child.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}
 await q('ROLLBACK');await q('BEGIN');
 // Only this run's randomly named synthetic tenant and two synthetic identities.
 for(const table of ['ops.people','core.idempotency_keys','core.audit_log','core.user_sessions','core.memberships'])await q(`DELETE FROM ${table} WHERE tenant_id=$1`,[tenant]);
 for(const id of [space,partner,master])await q('DELETE FROM core.contexts WHERE id=$1 AND tenant_id=$2',[id,tenant]);
 await q('DELETE FROM core.tenants WHERE id=$1',[tenant]);
 await q('DELETE FROM core.users WHERE email=ANY($1::text[])',[ [managerEmail,personEmail] ]);
 await q('COMMIT');await db.end();
}
