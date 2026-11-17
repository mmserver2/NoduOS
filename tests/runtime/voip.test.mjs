import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {extensionInput,voipEnabled,voipHandler} from '../../modules/condo-voip/runtime.mjs';
import {nodevoiceRouting} from '../../apps/api/src/nodevoice-routing.mjs';
import {commercialModules,requireModuleResource} from '../../apps/api/src/module-registry.mjs';
const id='12345678-1234-4234-8234-123456789abc';
const body={name:'Unidade 101',unitId:id,personId:id,dialCode:'101',mobile:'+55 (83) 99834-1498'};
test('VoIP is a separate commercial module',()=>{assert.ok(commercialModules.includes('condo.voip'));assert.doesNotThrow(()=>requireModuleResource('condo.voip','voip-extensions'));assert.throws(()=>requireModuleResource('condo.access','voip-extensions'));});
test('registration validates identity and normalizes phone',()=>assert.equal(extensionInput(body).mobile,'83998341498'));
test('invalid registration and secret fields rejected',()=>{for(const value of [null,[],{...body,unitId:'bad'},{...body,dialCode:'101@trunk'},{...body,mobile:'12'},{...body,password:'secret'},{...body,tenantId:id}])assert.throws(()=>extensionInput(value),{code:'VOIP_INPUT_INVALID'});});
test('module state uses effective grants; unrelated DB errors propagate',async()=>{assert.equal(await voipEnabled({query:async()=>({rows:[{module_id:'condo.voip'}]})}),true);assert.equal(await voipEnabled({query:async()=>({rows:[]})}),false);await assert.rejects(voipEnabled({query:async()=>{throw Error('DB unavailable');}}),/DB unavailable/);});
function handler(overrides={}){
 const queries=[];let sent;
 const fail=(status,code,message)=>{throw Object.assign(Error(message),{status,code});};
 const h=voipHandler({withTenant:async(s,fn)=>fn({query:async(sql,args)=>{queries.push({sql,args});return {rows:[]};}}),readJson:async r=>r.body,send:(_res,status,data)=>{sent={status,data};},fail,idempotent:()=>{throw Error('Must not mutate');},randomUUID:()=>id,audit:()=>{},sameOrigin:r=>{if(r.headers?.['x-noduos-csrf']!=='1')fail(403,'CSRF_REJECTED','Denied');},requireCapability:(s,c)=>{if(!s.capabilities?.includes(c))fail(403,'AUTHORIZATION_DENIED','Denied');},pilotRoutes:async()=>{throw Error('Must not expose pilot');},...overrides});
 return {h,queries,sent:()=>sent};
}
const admin={tenantId:id,contextId:id,userId:id,capabilities:['condo.voip.read','condo.voip.write']};
test('disabled module blocks management before listing pilots',async()=>{const {h,queries}=handler();await assert.rejects(h({method:'GET'},{},{pathname:'/v1/voip'},admin,id),{code:'MODULE_DISABLED'});assert.equal(queries.length,1);});
test('read-only profile cannot create extension requests',async()=>{const {h,queries}=handler();await assert.rejects(h({method:'POST',body,headers:{'x-noduos-csrf':'1'}},{},{pathname:'/v1/voip/extensions'},{...admin,capabilities:['condo.voip.read']},id),{code:'AUTHORIZATION_DENIED'});assert.equal(queries.length,0);});
test('missing CSRF rejected before writing requests',async()=>{const {h,queries}=handler();await assert.rejects(h({method:'POST',body},{},{pathname:'/v1/voip/extensions'},admin,id),{code:'CSRF_REJECTED'});assert.equal(queries.length,0);});
test('license metadata endpoint cannot independently modify contracts',async()=>{const {h,queries}=handler();await assert.rejects(h({method:'PATCH'},{},{pathname:'/v1/hierarchy/'+id+'/voip'},admin,id),{status:405});assert.equal(queries.length,0);});
test('unrelated paths remain untouched',async()=>{const {h}=handler();assert.equal(await h({method:'GET'},{},{pathname:'/v1/people'},admin,id),false);});

async function voiceFixture(run,enabled){
 const dir=await mkdtemp(join(tmpdir(),'voip-license-'));
 try{
 const file=join(dir,'routes.json');await writeFile(file,JSON.stringify({routes:[{enabled:true,extension:'1009',endpoint:'nv-resident-1009',mobile:'83998341498',tenantId:id,contextId:id,userId:id,personId:id,unitId:id,password:'test-only'}]}));
 let response,turnCalls=0,queries=0;
 const routing=nodevoiceRouting({routesFile:file,withTenant:async(s,fn)=>fn({query:async(sql)=>{queries++;if(sql.includes('effective_modules'))return {rows:enabled?[{module_id:'condo.voip'}]:[]};if(sql.includes('portal_self'))return {rows:[{data:{person:{id}}}]};return {rowCount:1};}}),send:(_res,status,data)=>{response={status,data};},turn:{configured:true,credentials:async()=>{turnCalls++;return {iceServers:[]};}}});
 await run(routing,()=>({response,turnCalls,queries}));
 }finally{await rm(dir,{recursive:true,force:true});}
}
test('revocation hides resident credentials and prevents TURN consumption',()=>voiceFixture(async(r,state)=>{await r.portal({method:'GET'},{},{pathname:'/v1/portal/voice'},{...admin,role:'end_user'},id);assert.deepEqual(state().response.data,{available:false});await r.portal({method:'GET'},{},{pathname:'/v1/portal/voice/ice'},{...admin,role:'end_user'},id);assert.equal(state().response.status,403);assert.equal(state().turnCalls,0);},false));
test('revocation denies the intercom route even when PBX configuration exists',()=>voiceFixture(async(r,state)=>{assert.equal(await r.resolveRoute('1009',id,id),null);assert.equal(state().queries,1);},false));
test('licensed pilot still resolves and resident can obtain own account',()=>voiceFixture(async(r,state)=>{assert.equal((await r.resolveRoute('1009',id,id)).appEndpoint,'nv-resident-1009');await r.portal({method:'GET'},{},{pathname:'/v1/portal/voice'},{...admin,role:'end_user'},id);assert.equal(state().response.data.available,true);},true));
