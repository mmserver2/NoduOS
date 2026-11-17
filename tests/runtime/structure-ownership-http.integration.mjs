import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import http from 'node:http';
import pg from 'pg';
import {hashPassword} from '../../apps/api/src/security.mjs';
assert.equal(process.env.PGDATABASE,'noduos_ownership_test_20261023');
const db=new pg.Client({host:'/var/run/postgresql',user:'postgres',database:process.env.PGDATABASE});await db.connect();
const q=(sql,args=[])=>db.query(sql,args),id=()=>randomUUID(),checks=[];
const check=name=>{checks.push(name);console.log('PASS '+name);};
const tenant=id(),master=id(),partner=id(),otherPartner=id(),partnerUser=id(),password='Qa!9'+randomBytes(15).toString('hex');
let child;let logs='';
async function api(path,{token,body,key=id(),method=body===undefined?'GET':'POST'}={}){return new Promise((resolve,reject)=>{const req=http.request({host:'127.0.0.1',port:14129,path,method,headers:{'content-type':'application/json','x-noduos-csrf':'1','idempotency-key':key,...(token?{authorization:'Bearer '+token}:{})}},r=>{let text='';r.on('data',b=>text+=b);r.on('end',()=>resolve({status:r.statusCode,body:text?JSON.parse(text):{}}));});req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));});}
try{
 const credential=await hashPassword(password);
 await q('INSERT INTO core.tenants(id,slug,display_name) VALUES($1,$2,$3)',[tenant,'qa-'+tenant,'QA Estrutura']);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name) VALUES($1,$2,'master','QA Master')",[master,tenant]);
 await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id) VALUES($1,$3,'partner','QA Parceiro',$4),($2,$3,'partner','QA Outro Parceiro',$4)",[partner,otherPartner,tenant,master]);
 await q("INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params) VALUES($1,$2,'QA Parceiro',$3,$4,$5)",[partnerUser,partnerUser+'@example.invalid',credential.salt,credential.hash,JSON.stringify(credential.params)]);
 await q("INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES($1,$2,$3,$4,'owner')",[id(),partnerUser,tenant,partner]);
 const modules=['condo.management','condo.residents','condo.reservations','condo.visitors','condo.access'];
 for(const ctx of [master,partner,otherPartner])for(const mod of modules)await q('INSERT INTO core.module_entitlements(tenant_id,context_id,module_id,enabled) VALUES($1,$2,$3,true)',[tenant,ctx,mod]);
 child=spawn(process.execPath,['apps/api/src/server.mjs'],{cwd:process.cwd(),env:{PATH:process.env.PATH,DATABASE_URL:`postgresql://postgres@localhost/${process.env.PGDATABASE}?host=/var/run/postgresql&options=-c%20role%3Dnoduos_app`,NODUOS_API_HOST:'127.0.0.1',NODUOS_API_PORT:'14129',NODUOS_COOKIE_SECURE:'0',DEVICE_SECRET_KEY:randomBytes(32).toString('base64'),PERSON_PHOTO_DIR:'/tmp/ownership-test-photos',DEVICE_SECRET_DIR:'/tmp/ownership-test-devices',COMMUNITY_ENABLED:'1',COMMUNITY_INVITE_KEY:randomBytes(32).toString('hex')},stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);
 for(let i=0;i<60;i++){try{if((await api('/health')).status===200)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 let r=await api('/v1/auth/login',{body:{email:partnerUser+'@example.invalid',password}});assert.equal(r.status,200);const partnerToken=r.body.accessToken;
 const managerEmail=id()+'@example.invalid';
 const provision={name:'QA Cliente',organizationType:'condominium',modules,managerName:'QA Gestor',managerEmail,managerTemporaryPassword:password,initialStructure:{blocks:2,unitsPerBlock:3,unitKind:'unit',reception:true}};
 const key=id();r=await api('/v1/hierarchy',{token:partnerToken,body:provision,key});assert.equal(r.status,201,r.body.error?.message);const context=r.body.id;
 r=await api('/v1/hierarchy',{token:partnerToken,body:provision,key});assert.equal(r.status,201);assert.equal(r.body.id,context);assert.equal((await q('SELECT count(*)::int n FROM ops.spaces WHERE context_id=$1',[context])).rows[0].n,9);check('Criação transacional: 2 blocos, 6 unidades e recepção; reenvio não duplica');
 r=await api(`/v1/hierarchy/${context}/structure`,{token:partnerToken});assert.equal(r.status,200);const inventory=r.body.items;const unit=inventory.find(s=>s.kind==='unit'),second=inventory.filter(s=>s.kind==='unit')[1];
 r=await api('/v1/auth/login',{body:{email:managerEmail,password}});assert.equal(r.status,200);let managerToken=r.body.accessToken;
 // Issued manager credentials require the existing first-access step.
 if(r.body.user.initialPasswordRequired){const changed=await api('/v1/auth/initial-password',{token:managerToken,body:{password,confirmation:password}});assert.equal(changed.status,200);}
 for(const path of ['/v1/spaces','/v1/community/spaces','/v1/community/spaces/attach-existing','/v1/people/access-spaces','/v1/flat/units'])assert.equal((await api(path,{token:managerToken,body:{name:'Não deve criar',kind:'unit'}})).status,403,path);
 assert.equal((await api(`/v1/hierarchy/${context}/structure`,{token:managerToken,body:{name:'Não deve criar',kind:'unit'}})).status,403);check('Gestor impedido de editar estrutura em todos os endpoints antigos e no novo');
 const outside=id();await q("INSERT INTO core.contexts(id,tenant_id,kind,name,parent_id,organization_type) VALUES($1,$2,'organization','QA Fora da carteira',$3,'condominium')",[outside,tenant,otherPartner]);
 assert.equal((await api(`/v1/hierarchy/${outside}/structure`,{token:partnerToken})).status,403);check('Parceiro não consulta estrutura de cliente de outro parceiro');
 const people=[];
 for(const name of ['Pessoa A','Pessoa B']){r=await api('/v1/people',{token:managerToken,body:{name,email:id()+'@example.invalid',deviceIds:[],profile:{kind:'resident',unitId:unit.id,spaceIds:[unit.id],validity:'permanent'}}});assert.equal(r.status,201,r.body.error?.message);people.push(r.body.id);}
 r=await api(`/v1/hierarchy/${context}/structure`,{token:partnerToken,method:'PATCH',body:{id:unit.id,name:'Unidade renomeada',kind:'unit',parentId:unit.parent_id,capacity:4}});assert.equal(r.status,200,r.body.error?.message);assert.equal((await q('SELECT count(*)::int n FROM ops.people WHERE unit_id=$1',[unit.id])).rows[0].n,2);check('Parceiro edita unidade mantendo identificador e vínculos');
 r=await api('/v1/community/units-overview',{token:managerToken});assert.equal(r.status,200);assert.equal(r.body.items.find(s=>s.id===unit.id).people.length,2);assert.equal(r.body.items.find(s=>s.id===second.id).people.length,0);check('Panorama distingue unidade com 2 usuários e unidade sem usuários');
 r=await api(`/v1/people/${people[0]}/permissions`,{token:managerToken,method:'PUT',body:{reserve:[second.id],invite:[unit.id]}});assert.equal(r.status,200,r.body.error?.message);
 const policies=(await q('SELECT person_id,action,effect,location_id FROM community.policies WHERE context_id=$1 AND status=\'active\'',[context])).rows;
 assert.ok(policies.filter(p=>p.effect==='allow').every(p=>p.person_id===people[0]));check('Permissões individuais não criam permissões para outra pessoa do mesmo perfil');
 const accounts=(await q('SELECT p.id,p.email FROM ops.people p WHERE p.id=ANY($1::uuid[])',[people])).rows;
 // Use password reset only on QA accounts; no physical device exists in this database.
 for(const person of people){r=await api(`/v1/people/${person}/password`,{token:managerToken,method:'PUT',body:{password,confirmation:password}});assert.equal(r.status,200,r.body.error?.message);}
 const tokens=[];for(const person of people){r=await api('/v1/auth/login',{body:{email:accounts.find(p=>p.id===person).email,password}});assert.equal(r.status,200);tokens.push(r.body.accessToken);}
 const a=await api('/v1/community/me/options',{token:tokens[0]}),b=await api('/v1/community/me/options',{token:tokens[1]});assert.equal(a.status,200);assert.equal(b.status,200);assert.equal(a.body.items.find(s=>s.id===second.id)?.canReserve,true);assert.equal(a.body.items.find(s=>s.id===unit.id)?.canInvite,true);assert.equal(b.body.items.length,0);check('Portal aplica reserva e convite somente à Pessoa A');
 r=await api(`/v1/people/${people[0]}`,{token:managerToken,method:'PATCH',body:{name:'Pessoa A editada',email:accounts.find(p=>p.id===people[0]).email,deviceIds:[],profile:{kind:'resident',unitId:unit.id,spaceIds:[unit.id],validity:'permanent'}}});assert.equal(r.status,200);r=await api('/v1/community/me/options',{token:tokens[0]});assert.equal(r.body.items.find(s=>s.id===unit.id)?.canInvite,true);check('Editar o cadastro conserva as permissões individuais já salvas');
 r=await api(`/v1/people/${people[0]}/permissions`,{token:managerToken,method:'PUT',body:{reserve:[],invite:[]}});assert.equal(r.status,200);r=await api('/v1/community/me/options',{token:tokens[0]});assert.equal(r.body.items.length,0);check('Desmarcar permissões revoga as opções no portal');
 const role=(await q('SELECT role_id FROM community.assignments WHERE person_id=$1 LIMIT 1',[people[0]])).rows[0].role_id;
 await q("INSERT INTO community.policies(id,tenant_id,context_id,role_id,location_id,action,effect) VALUES($1,$2,$3,$4,$5,'reserve','allow')",[id(),tenant,context,role,second.id]);
 r=await api('/v1/community/me/options',{token:tokens[0]});assert.equal(r.body.items.length,0);check('Regra geral posterior não amplia pessoa já configurada individualmente');
 assert.equal((await api('/v1/community/policies',{token:managerToken,body:{}})).status,403);check('Cadastro antigo de regras orienta a usar permissões da pessoa');
 r=await api(`/v1/people/${people[0]}/permissions`,{token:managerToken,method:'PUT',body:{reserve:[second.id],invite:[]}});assert.equal(r.status,200);
 await q("INSERT INTO community.policies(id,tenant_id,context_id,role_id,location_id,action,effect) VALUES($1,$2,$3,$4,$5,'reserve','deny')",[id(),tenant,context,role,second.id]);r=await api('/v1/community/me/options',{token:tokens[0]});assert.equal(r.body.items.length,0);check('Bloqueio geral existente prevalece sobre permissão individual');
 const coworkEmail=id()+'@example.invalid';r=await api('/v1/hierarchy',{token:partnerToken,body:{...provision,name:'QA Cowork',organizationType:'coworking',managerEmail:coworkEmail,initialStructure:{blocks:0,unitsPerBlock:2,unitKind:'room',reception:true}}});assert.equal(r.status,201,r.body.error?.message);const cowork=r.body.id;
 r=await api('/v1/auth/login',{body:{email:coworkEmail,password}});assert.equal(r.status,200);const coworkToken=r.body.accessToken;await api('/v1/auth/initial-password',{token:coworkToken,body:{password,confirmation:password}});
 const catalogType=id();await q('INSERT INTO cowork.sites(context_id,tenant_id,slug,config) VALUES($1,$2,$3,$4)',[cowork,tenant,'qa-'+cowork,JSON.stringify({types:[{id:catalogType,name:'Sala QA'}]})]);
 const room=(await q("SELECT s.id,s.name FROM ops.spaces s JOIN community.locations l ON l.id=s.id WHERE s.context_id=$1 AND l.kind='room' ORDER BY s.name LIMIT 1",[cowork])).rows[0];
 r=await api('/v1/cowork/rooms',{token:coworkToken,body:{spaceId:room.id,typeId:catalogType}});assert.equal(r.status,201,r.body.error?.message);assert.equal((await q('SELECT id FROM cowork.rooms WHERE context_id=$1',[cowork])).rows[0].id,room.id);check('Catálogo de cowork reaproveita a sala do parceiro com o mesmo identificador');
 r=await api('/v1/cowork/rooms',{token:coworkToken,body:{name:'Sala inventada',typeId:catalogType}});assert.equal(r.status,400);r=await api('/v1/cowork/rooms/'+room.id,{token:coworkToken,method:'PATCH',body:{name:'Nome inventado',status:'active',version:1}});assert.equal(r.status,403);check('Gestor não cria nem renomeia estrutura pelo catálogo do cowork');
 r=await api('/v1/cowork/rooms/'+room.id,{token:coworkToken,method:'PATCH',body:{name:room.name,status:'maintenance',version:1}});assert.equal(r.status,200);check('Gestor continua podendo colocar uma sala em manutenção');
 assert.equal((await q('SELECT count(*)::int n FROM community.remote_open_attempts')).rows[0].n,0);check('Nenhum comando físico ou integração de câmera acionado');
 await writeFile('/tmp/ownership-http-validation.json',JSON.stringify({status:'PASS',checks,isolatedDatabase:process.env.PGDATABASE,productionWrites:0},null,2));
}catch(e){console.error(e.message);console.error(logs.slice(-3000));process.exitCode=1;}finally{if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));}await db.end();}
