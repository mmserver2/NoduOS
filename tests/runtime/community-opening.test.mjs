import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizedOpeningPoint,hikvisionOpenAccepted} from '../../modules/condo-management/community-opening.mjs';
import {allowsCommunityPortalRequest} from '../../modules/condo-management/community-portal-allowlist.mjs';

const tenant='11111111-1111-4111-8111-111111111111';
const context='22222222-2222-4222-8222-222222222222';
const person='33333333-3333-4333-8333-333333333333';
const point='44444444-4444-4444-8444-444444444444';
const role='55555555-5555-4555-8555-555555555555';
const location='66666666-6666-4666-8666-666666666666';
const session={tenantId:tenant,contextId:context,role:'end_user'};
const basePoint={id:point,name:'Portão',status:'active',opening_enabled:true,device_id:role,camera_device_id:location,camera_kind:'camera',camera_name:'Entrada'};
function database({binding=true,policy=true,grant=true,pointRow=basePoint}={}){
 return {query:async sql=>{
  if(sql.includes('core.portal_self()'))return {rows:[{data:{person:{id:person}}}]};
  if(sql.includes('FROM community.access_points p'))return {rows:[pointRow]};
  if(sql.includes('FROM ops.people'))return {rows:[sql.includes('tenant_id AS "tenantId"')&&sql.includes('context_id AS "contextId"')?{id:person,tenantId:tenant,contextId:context,status:'active'}:{id:person,status:'active'}]};
  if(sql.includes('FROM community.assignments'))return {rows:binding?[{tenantId:tenant,contextId:context,personId:person,roleId:role,spaceId:location,status:'active',validFrom:new Date('2025-01-01T00:00:00Z'),validUntil:null}]:[]};
  if(sql.includes('FROM community.person_opening_permissions'))return {rows:grant?[{enabled:true}]:[]};
  if(sql.includes('FROM community.policies'))return {rows:policy?[{tenantId:tenant,contextId:context,roleId:role,resourceId:point,bindingSpaceId:location,action:'remote_open',effect:policy==='deny'?'deny':'allow',status:'active',validFrom:null,validUntil:null}]:[]};
  throw new Error('Unexpected query');
 }};
}
test('opening requires an individual grant and a current tenant-scoped binding',async()=>{
 assert.equal((await authorizedOpeningPoint(database(),session,point)).name,'Portão');
 await assert.rejects(()=>authorizedOpeningPoint(database({binding:false}),session,point),{code:'OPENING_DENIED'});
 await assert.rejects(()=>authorizedOpeningPoint(database({grant:false}),session,point),{code:'OPENING_DENIED'});
 assert.equal((await authorizedOpeningPoint(database({policy:false}),session,point)).name,'Portão');
 await assert.rejects(()=>authorizedOpeningPoint(database({policy:'deny'}),session,point),{code:'OPENING_EXPLICITLY_DENIED'});
 await assert.rejects(()=>authorizedOpeningPoint(database({pointRow:{...basePoint,opening_enabled:false}}),session,point),{code:'OPENING_DENIED'});
 await assert.rejects(()=>authorizedOpeningPoint(database(),{...session,role:'admin'},point),{code:'OPENING_DENIED'});
});
test('only narrow portal video and open operations pass route admission',()=>{
 assert.equal(allowsCommunityPortalRequest('GET','/v1/portal/openings'),true);
 assert.equal(allowsCommunityPortalRequest('POST',`/v1/portal/openings/${point}/preview`),true);
 assert.equal(allowsCommunityPortalRequest('POST',`/v1/portal/openings/${point}/activate`),true);
 assert.equal(allowsCommunityPortalRequest('PATCH',`/v1/portal/openings/${point}/activate`),false);
 assert.equal(allowsCommunityPortalRequest('POST',`/v1/portal/openings/${point}/delete`),false);
});
test('physical acknowledgment is not inferred from timeout or HTTP alone',()=>{
 assert.equal(hikvisionOpenAccepted(200,'<ResponseStatus><statusCode>1</statusCode><statusString>OK</statusString></ResponseStatus>'),true);
 assert.equal(hikvisionOpenAccepted(200,'<ResponseStatus><statusCode>2</statusCode><statusString>Error</statusString></ResponseStatus>'),false);
 assert.equal(hikvisionOpenAccepted(500,'<statusCode>1</statusCode><statusString>OK</statusString>'),false);
});
