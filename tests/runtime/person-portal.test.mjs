import test from 'node:test';
import assert from 'node:assert/strict';
import {allowsPortalRequest,portalHandler} from '../../modules/condo-residents/portal.mjs';
test('portal allowlist rejects admin reads, writes, devices and arbitrary person ids',()=>{
 for(const path of ['/v1/overview','/v1/people','/v1/devices','/v1/network/tunnels','/v1/audit','/v1/hierarchy','/v1/modules/condo.people/people','/v1/people/123'])
  for(const method of ['GET','POST','PATCH','DELETE'])assert.equal(allowsPortalRequest(method,path),false);
 assert.equal(allowsPortalRequest('GET','/v1/portal/me'),true);
 assert.equal(allowsPortalRequest('GET','/v1/portal/charges'),true);
 assert.equal(allowsPortalRequest('POST','/v1/portal/charges'),false);
 assert.equal(allowsPortalRequest('PUT','/v1/settings'),false);
 assert.equal(allowsPortalRequest('GET','/v1/account'),true);
});
test('resident charges are restricted to the current person and context',async()=>{
 const session={role:'end_user',tenantId:'tenant-a',contextId:'context-a'},calls=[];let response;
 const h=portalHandler({withTenant:async(s,fn)=>{assert.equal(s,session);return fn({query:async(sql,args)=>{calls.push({sql,args});return calls.length===1?{rows:[{data:{person:{id:'person-a'}}}]}:{rows:[{id:'charge-a'}]};}});},send:(_res,status,body)=>{response={status,body};},fail:(status)=>{throw Object.assign(new Error('denied'),{status});}});
 assert.equal(await h.private({method:'GET'},null,{pathname:'/v1/portal/charges'},session,'cid'),true);
 assert.deepEqual(calls[1].args,['tenant-a','context-a','person-a']);
 assert.match(calls[1].sql,/source_kind='person' AND source_id=\$3/);
 assert.deepEqual(response,{status:200,body:{items:[{id:'charge-a'}]}});
 await assert.rejects(()=>h.private({method:'GET'},null,{pathname:'/v1/portal/charges'},{role:'admin'},'cid'),{status:403});
});
test('operator cannot generate portal membership invitations',async()=>{
 const handler=portalHandler({fail:(status)=>{throw Object.assign(new Error('denied'),{status});}});
 await assert.rejects(()=>handler.private({method:'POST'},null,{pathname:'/v1/people/00000000-0000-0000-0000-000000000000/portal-invitation'},{role:'operator',user:{contextKind:'organization'}},'id'),{status:403});
});
test('activation rejects malformed token before reading an account',async()=>{
 let queries=0;
 const h=portalHandler({sameOrigin(){},rateLimit(){},clientIp(){return 'test';},readJson:async()=>({token:'bad',password:'test'}),query:async()=>{queries++;},fail(status){throw Object.assign(new Error('denied'),{status});}});
 await assert.rejects(()=>h.public({method:'POST'},null,{pathname:'/v1/portal/activate'},'id'),{status:400});assert.equal(queries,0);
});
