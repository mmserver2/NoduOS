import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const origin='http://127.0.0.1:4100';
const raw=await readFile('/opt/noduos/shared/secrets/pilot-admin-credentials.txt','utf8');
const email=/^EMAIL=(.*)$/m.exec(raw)?.[1].trim(),password=/^PASSWORD=(.*)$/m.exec(raw)?.[1].trim();
let access;
async function call(path,init={}){return fetch(origin+path,{...init,headers:{'content-type':'application/json',...(access?{authorization:`Bearer ${access}`}:{})},signal:AbortSignal.timeout(10000)});}
try{
 const login=await call('/v1/auth/login',{method:'POST',body:JSON.stringify({email,password})});assert.equal(login.status,200);access=(await login.json()).accessToken;
 const contexts=await call('/v1/auth/contexts');assert.equal(contexts.status,200);const items=(await contexts.json()).items;const master=items.filter(item=>item.kind==='master');assert.equal(master.length,1);assert.equal(master[0].canProvision,true);
 const oldAccess=access;
 const switched=await fetch(origin+'/v1/auth/context',{method:'POST',headers:{authorization:`Bearer ${access}`,'content-type':'application/json','x-noduos-csrf':'1'},body:JSON.stringify({contextId:master[0].id}),signal:AbortSignal.timeout(10000)});
 assert.equal(switched.status,200);const next=await switched.json();access=next.accessToken;assert.equal(next.user.contextKind,'master');assert.ok(next.user.capabilities.includes('hierarchy.read'));
 assert.equal((await fetch(origin+'/v1/auth/me',{headers:{authorization:`Bearer ${oldAccess}`}})).status,401);
 const hierarchy=await call('/v1/hierarchy');assert.equal(hierarchy.status,200);assert.equal((await hierarchy.json()).items.length,0,'No partner should be created by deployment');
 const brand=await call('/v1/settings');assert.equal(brand.status,200);assert.equal((await brand.json()).organization_name,'NodeOS Master');
 console.log('PASS: same-account Master, authorized context switch, prior-token revocation, empty partner portfolio and resolved identity; no client/partner created');
}finally{if(access)await fetch(origin+'/v1/auth/logout',{method:'POST',headers:{authorization:`Bearer ${access}`,'x-noduos-csrf':'1'}});}
