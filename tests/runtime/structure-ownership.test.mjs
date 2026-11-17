import test from 'node:test';
import assert from 'node:assert/strict';
import {validateInitialStructure,requireStructurePartner,blockManagerStructureWrite} from '../../apps/api/src/partner-structure.mjs';
import {communityDecision} from '../../modules/condo-management/community-policy.mjs';
const manager={role:'owner',user:{contextKind:'organization',canProvision:false}};
test('only a provisioning partner edits structure; old manager paths reject writes',()=>{
 assert.throws(()=>requireStructurePartner(manager),{code:'STRUCTURE_PARTNER_ONLY'});
 assert.throws(()=>requireStructurePartner({role:'viewer',user:{contextKind:'partner',canProvision:true}}),{code:'STRUCTURE_PARTNER_ONLY'});
 assert.doesNotThrow(()=>requireStructurePartner({role:'owner',user:{contextKind:'partner',canProvision:true}}));
 for(const path of ['/v1/spaces','/v1/community/spaces','/v1/community/spaces/attach-existing','/v1/people/access-spaces','/v1/flat/units'])assert.throws(()=>blockManagerStructureWrite({method:'POST'},new URL('http://test'+path),manager),{code:'STRUCTURE_PARTNER_ONLY'});
 assert.doesNotThrow(()=>blockManagerStructureWrite({method:'GET'},new URL('http://test/v1/people/access-spaces'),manager));
});
test('bulk structure counts are bounded and no blocks is supported',()=>{
 assert.deepEqual(validateInitialStructure({blocks:0,unitsPerBlock:12,unitKind:'room',reception:true}),{blocks:0,unitsPerBlock:12,unitKind:'room',reception:true});
 for(const input of [{blocks:-1},{unitsPerBlock:0},{blocks:100,unitsPerBlock:500},{reception:'yes'}])assert.throws(()=>validateInitialStructure({blocks:2,unitsPerBlock:10,unitKind:'unit',reception:false,...input}),{code:'STRUCTURE_INVALID'});
});
const scope={tenantId:'tenant',contextId:'context'},person={...scope,id:'person',status:'active'},resource={...scope,id:'space',status:'active'};
const binding={...scope,personId:'person',roleId:'role',spaceId:'space',status:'active',canInvite:true,validFrom:'2026-01-01T00:00:00Z',validUntil:null};
const policy={...scope,roleId:'role',resourceId:'space',status:'active',action:'reserve',effect:'allow',validFrom:null,validUntil:null};
const decision=policies=>communityDecision({...scope,person,resource,bindings:[binding],policies,action:'reserve',at:'2026-10-23T12:00:00Z'});
test('an individual permission cannot authorize another person with the same role',()=>{
 assert.equal(decision([{...policy,personId:'another-person'}]).allowed,false);
 assert.equal(decision([{...policy,personId:'person'}]).allowed,true);
 assert.equal(decision([{...policy,personId:'another-person',effect:'deny'},policy]).allowed,true);
 assert.equal(decision([{...policy,personId:'person'},{...policy,effect:'deny'}]).allowed,false);
});
test('a person configured individually never inherits future broad grants',()=>{
 const input={...scope,person:{...person,actionsConfigured:['reserve']},resource,bindings:[binding],action:'reserve',at:'2026-10-23T12:00:00Z'};
 assert.equal(communityDecision({...input,policies:[policy]}).allowed,false);
 assert.equal(communityDecision({...input,policies:[{...policy,personId:'person'}]}).allowed,true);
 assert.equal(communityDecision({...input,bindings:[{...binding,validUntil:'2026-10-01T00:00:00Z'}],policies:[{...policy,personId:'person'}]}).allowed,false);
});
