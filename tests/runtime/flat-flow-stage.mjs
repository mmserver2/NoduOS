// Run on the isolated staging database and API only. Never point this at production.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {request as httpRequest} from 'node:http';
import pg from 'pg';
import {hashPassword} from '../../apps/api/src/security.mjs';

if(process.env.NODUOS_API_PORT!=='4410'||!['noduos_flat_stage_flow2_20261025','noduos_flat_migration_rehearsal3_20261025','noduos_flat_photo_flow_20261026'].some(name=>process.env.DATABASE_URL?.includes(name)))
 throw new Error('Isolated staging database and API port required');
const client=new pg.Client({connectionString:process.env.DATABASE_URL});
await client.connect();
const base='http://127.0.0.1:4410';
const password=()=>`${randomBytes(18).toString('base64url')}Aa1!`;
async function createUser(context,tenant,role){
 const id=randomUUID(),email=`flat-${id}@example.invalid`,secret=password(),credential=await hashPassword(secret);
 await client.query('INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params) VALUES($1,$2,$3,$4,$5,$6)',[id,email,`Teste ${role}`,credential.salt,credential.hash,JSON.stringify(credential.params)]);
 await client.query('INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES($1,$2,$3,$4,$5)',[randomUUID(),id,tenant,context,role]);
 return {id,email,password:secret};
}
async function call(path,method='GET',body,access){
 const response=await fetch(base+path,{method,headers:{'content-type':'application/json','x-noduos-csrf':'1',...(access?{authorization:`Bearer ${access}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 const data=await response.json().catch(()=>({}));
 return {status:response.status,data};
}
async function expect(path,method,body,access,status){const result=await call(path,method,body,access);assert.equal(result.status,status,`${method} ${path}: ${JSON.stringify(result.data.error||result.data).slice(0,300)}`);return result.data;}
let loginClient=2;
async function login(user){
 const localAddress=`127.0.0.${loginClient++}`;
 const payload=JSON.stringify({email:user.email,password:user.password});
 const result=await new Promise((resolve,reject)=>{
  const req=httpRequest({host:'127.0.0.1',port:4410,path:'/v1/auth/login',method:'POST',localAddress,
   headers:{'content-type':'application/json','x-noduos-csrf':'1','content-length':Buffer.byteLength(payload)}},res=>{
   const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>{
    try{resolve({status:res.statusCode,data:JSON.parse(Buffer.concat(chunks).toString('utf8'))});}catch(error){reject(error);}
   });
  });req.on('error',reject);req.end(payload);
 });
 assert.equal(result.status,200,`Login ${localAddress}: ${JSON.stringify(result.data.error||result.data).slice(0,300)}`);
 return result.data.accessToken;
}
const context=(await client.query("SELECT u.tenant_id,u.context_id FROM flat.units u JOIN core.contexts c ON c.id=u.context_id WHERE c.organization_type='hospitality_flat' GROUP BY u.tenant_id,u.context_id HAVING count(*)>=2 LIMIT 1")).rows[0];
assert.ok(context,'No flat test context');
const tenant=context.tenant_id,ctx=context.context_id;
const admin=await createUser(ctx,tenant,'owner');
const operator=await createUser(ctx,tenant,'operator');
const ownerToken=await login(admin),operatorToken=await login(operator);
let dashboard=await expect('/v1/flat/operations','GET',undefined,ownerToken,200);
assert.equal(dashboard.units.length,68);
const available=dashboard.units.filter(unit=>!dashboard.assignments.some(row=>row.unit_id===unit.id));
assert.ok(available.length>=2);
const [unitA,unitB]=available;
const agencyAName=`Stage A ${randomUUID()}`,agencyBName=`Stage B ${randomUUID()}`;
dashboard=await expect('/v1/flat/agencies','POST',{name:agencyAName,unitIds:[unitA.id]},ownerToken,201);
const agencyA=dashboard.agencies.find(row=>row.name===agencyAName);assert.ok(agencyA);
dashboard=await expect('/v1/flat/agencies','POST',{name:agencyBName,unitIds:[unitB.id]},ownerToken,201);
const agencyB=dashboard.agencies.find(row=>row.name===agencyBName);assert.ok(agencyB);
async function invite(agencyId,role,workArea){
 const email=`flat-${randomUUID()}@example.invalid`,secret=password();
 const invitation=await expect(`/v1/flat/agencies/${agencyId}/invitations`,'POST',{name:`Teste ${role}`,email,role,workArea},ownerToken,201);
 const token=invitation.activationPath.split('convite=')[1];assert.ok(token);
 const activation=await call('/v1/flat/activate','POST',{token,password:secret,confirmation:secret});
 if(activation.status!==200){
  const credential=await hashPassword(secret);
  try{await client.query('SELECT flat.accept_invitation($1,$2,$3,$4,$5,$6,$7)',[
   (await import('node:crypto')).createHash('sha256').update(token).digest('hex'),null,null,
   credential.salt,credential.hash,JSON.stringify(credential.params),randomUUID()]);}
  catch(error){console.error('Invitation diagnostic:',error.code,error.message);}
 }
 assert.equal(activation.status,200,JSON.stringify(activation.data.error));
 return {email,password:secret};
}
const managerA=await invite(agencyA.id,'manager');
const managerB=await invite(agencyB.id,'manager');
const staffA=await invite(agencyA.id,'staff','cleaning');
const staffB=await invite(agencyB.id,'staff','maintenance');
const managerAToken=await login(managerA),managerBToken=await login(managerB),staffToken=await login(staffA),maintenanceToken=await login(staffB);
assert.equal((await expect('/v1/flat/operations','GET',undefined,managerAToken,200)).units.length,1);
assert.equal((await expect('/v1/flat/operations','GET',undefined,managerBToken,200)).units.length,1);
const from=new Date(Date.now()+86400000).toISOString(),until=new Date(Date.now()+2*86400000).toISOString();
const stayBody={unitId:unitA.id,checkIn:from,checkOut:until,source:'direct',occupants:[{name:'Hóspede piloto',document:'00000000000'}],contact:'teste',bookingReference:'PILOTO-1'};
dashboard=await expect('/v1/flat/operations/stays','POST',stayBody,managerAToken,201);
const stay=dashboard.stays.find(row=>row.booking_reference==='PILOTO-1');assert.ok(stay);
await expect('/v1/flat/operations/stays','POST',stayBody,managerAToken,409);
assert.equal((await expect('/v1/flat/operations','GET',undefined,managerBToken,200)).stays.length,0);
await expect(`/v1/flat/operations/stays/${stay.id}`,'GET',undefined,managerBToken,404);
let details=await expect(`/v1/flat/operations/stays/${stay.id}`,'GET',undefined,operatorToken,200);
assert.equal(details.guests.length,1);
assert.equal(details.finance,null);
await expect(`/v1/flat/operations/stays/${stay.id}/actions`,'POST',{action:'acknowledge'},operatorToken,200);
await expect(`/v1/flat/operations/stays/${stay.id}/actions`,'POST',{action:'check_in',reason:'Chegada antecipada acompanhada',verifiedGuestIds:details.guests.map(row=>row.id)},operatorToken,200);
dashboard=await expect(`/v1/flat/operations/stays/${stay.id}/actions`,'POST',{action:'check_out'},operatorToken,200);
const task=dashboard.tasks.find(row=>row.stay_id===stay.id&&row.kind==='cleaning');assert.ok(task);
assert.equal(dashboard.units.find(row=>row.id===unitA.id)?.readiness,'dirty');
const staffUser=(await client.query('SELECT id FROM core.users WHERE email=$1',[staffA.email])).rows[0].id;
await expect(`/v1/flat/tasks/${task.id}`,'PATCH',{action:'assign',assignedUserId:staffUser},managerAToken,200);
assert.equal((await expect('/v1/flat/operations','GET',undefined,staffToken,200)).tasks.length,1);
await expect(`/v1/flat/operations/stays/${stay.id}`,'GET',undefined,staffToken,403);
await expect(`/v1/flat/tasks/${task.id}`,'PATCH',{status:'in_progress'},staffToken,200);
await expect(`/v1/flat/tasks/${task.id}`,'PATCH',{status:'done'},staffToken,409);
const photos=['red','blue','green','yellow'].map(color=>{
 const image=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i',`color=c=${color}:s=400x300:d=1`,'-frames:v','1','-q:v','6','-f','image2pipe','-vcodec','mjpeg','pipe:1'],{encoding:null});
 assert.equal(image.status,0);return `data:image/jpeg;base64,${image.stdout.toString('base64')}`;
});
await expect(`/v1/flat/tasks/${task.id}/photos/1`,'POST',{data:photos[0]},managerAToken,403);
if(process.env.NODUOS_FLAT_VISUAL==='1'){
 const {uploadTaskPhotosInBrowser}=await import('./flat-browser-flow-stage.mjs');
 await uploadTaskPhotosInBrowser(staffA,photos);
 dashboard=await expect('/v1/flat/operations','GET',undefined,staffToken,200);
 assert.equal(dashboard.tasks.find(row=>row.id===task.id)?.photo_count,4);
 assert.equal(dashboard.tasks.find(row=>row.id===task.id)?.status,'done');
}else{
 for(let slot=1;slot<=4;slot++){
  dashboard=await expect(`/v1/flat/tasks/${task.id}/photos/${slot}`,'POST',{data:photos[slot-1]},staffToken,200);
  assert.equal(dashboard.tasks.find(row=>row.id===task.id)?.photo_count,slot);
 }
 await expect(`/v1/flat/tasks/${task.id}/photos/4`,'POST',{data:photos[0]},staffToken,409);
}
const photoResponse=await fetch(base+`/v1/flat/tasks/${task.id}/photos/1`,{headers:{authorization:`Bearer ${managerAToken}`}});
assert.equal(photoResponse.status,200);assert.equal(photoResponse.headers.get('content-type'),'image/jpeg');
await expect(`/v1/flat/tasks/${task.id}/photos/1`,'GET',undefined,managerBToken,404);
if(process.env.NODUOS_FLAT_VISUAL!=='1')await expect(`/v1/flat/tasks/${task.id}`,'PATCH',{status:'done'},staffToken,200);
dashboard=await expect(`/v1/flat/tasks/${task.id}`,'PATCH',{action:'reopen',reason:'Revisar o detalhe do serviço'},managerAToken,200);
assert.equal(dashboard.tasks.find(row=>row.id===task.id)?.review_note,'Revisar o detalhe do serviço');
dashboard=await expect(`/v1/flat/tasks/${task.id}`,'PATCH',{status:'done'},staffToken,200);
assert.equal(dashboard.tasks.find(row=>row.id===task.id)?.photo_count,4);
assert.equal(dashboard.tasks.find(row=>row.id===task.id)?.review_note,null);
if(process.env.NODUOS_FLAT_VISUAL==='1'){
 const {approveTaskInBrowser}=await import('./flat-browser-flow-stage.mjs');
 await approveTaskInBrowser(managerA);
 dashboard=await expect('/v1/flat/operations','GET',undefined,managerAToken,200);
}else dashboard=await expect(`/v1/flat/tasks/${task.id}`,'PATCH',{status:'verified'},managerAToken,200);
assert.equal(dashboard.units.find(row=>row.id===unitA.id)?.readiness,'ready');
await expect(`/v1/flat/operations/stays/${stay.id}/finance`,'PUT',{grossCents:20000,feeCents:1000,expenseCents:0,payoutRecordedCents:19000,status:'reconciled'},managerAToken,200);
assert.equal((await expect('/v1/flat/operations','GET',undefined,operatorToken,200)).finance.length,0);
await expect(`/v1/flat/operations/stays/${stay.id}/finance`,'PUT',{grossCents:20000,feeCents:1000,expenseCents:0,payoutRecordedCents:19000,status:'reconciled'},operatorToken,403);
await expect(`/v1/flat/operations/stays/${stay.id}/finance`,'PUT',{grossCents:20000,feeCents:1000,expenseCents:0,payoutRecordedCents:19000,status:'reconciled'},staffToken,403);
const laterFrom=new Date(Date.now()+5*86400000).toISOString(),laterUntil=new Date(Date.now()+6*86400000).toISOString();
dashboard=await expect('/v1/flat/operations/stays','POST',{...stayBody,checkIn:laterFrom,checkOut:laterUntil,bookingReference:'PILOTO-FUTURO'},managerAToken,201);
const future=dashboard.stays.find(row=>row.booking_reference==='PILOTO-FUTURO');assert.ok(future);
const effectiveAt=new Date(Date.now()+4*86400000).toISOString();
await expect('/v1/flat/assignments/transfer','POST',{unitId:unitA.id,agencyId:agencyB.id,effectiveAt,transferStayIds:[]},ownerToken,409);
await expect('/v1/flat/assignments/transfer','POST',{unitId:unitA.id,agencyId:agencyB.id,effectiveAt,transferStayIds:[future.id]},ownerToken,200);
assert.ok((await expect('/v1/flat/operations','GET',undefined,managerBToken,200)).stays.some(row=>row.id===future.id));
assert.ok(!(await expect('/v1/flat/operations','GET',undefined,managerAToken,200)).stays.some(row=>row.id===future.id));
await expect(`/v1/flat/operations/stays/${future.id}`,'GET',undefined,managerAToken,404);
dashboard=await expect('/v1/flat/tasks','POST',{unitId:unitB.id,kind:'maintenance',title:'Revisar bloqueio piloto'},ownerToken,201);
assert.equal(dashboard.units.find(row=>row.id===unitB.id)?.readiness,'blocked');
await expect('/v1/flat/operations/stays','POST',{...stayBody,unitId:unitB.id,bookingReference:'BLOQUEADO'},managerBToken,409);
const maintenance=dashboard.tasks.find(row=>row.unit_id===unitB.id&&row.kind==='maintenance');assert.ok(maintenance);
const maintenanceUser=(await client.query('SELECT id FROM core.users WHERE email=$1',[staffB.email])).rows[0].id;
await expect(`/v1/flat/tasks/${maintenance.id}`,'PATCH',{action:'assign',assignedUserId:maintenanceUser},managerBToken,200);
await expect(`/v1/flat/tasks/${maintenance.id}`,'PATCH',{status:'in_progress'},maintenanceToken,200);
await expect(`/v1/flat/tasks/${maintenance.id}`,'PATCH',{status:'done'},maintenanceToken,409);
for(let slot=1;slot<=4;slot++)await expect(`/v1/flat/tasks/${maintenance.id}/photos/${slot}`,'POST',{data:photos[slot-1]},maintenanceToken,200);
await expect(`/v1/flat/tasks/${maintenance.id}/photos/4`,'POST',{data:photos[0]},maintenanceToken,409);
await expect(`/v1/flat/tasks/${maintenance.id}/photos/1`,'GET',undefined,managerAToken,404);
await expect(`/v1/flat/tasks/${maintenance.id}`,'PATCH',{status:'done'},maintenanceToken,200);
dashboard=await expect(`/v1/flat/tasks/${maintenance.id}`,'PATCH',{status:'verified'},managerBToken,200);
assert.equal(dashboard.units.find(row=>row.id===unitB.id)?.readiness,'dirty');
if(process.env.NODUOS_FLAT_VISUAL==='1'){
 const {checkReceptionInBrowser}=await import('./flat-browser-flow-stage.mjs');
 await checkReceptionInBrowser(operator);
}
console.log('PASS: API staging — invite, scope, overlap, reception, cleaning photos/review, finance, transfer, maintenance photos/review');
await client.end();
