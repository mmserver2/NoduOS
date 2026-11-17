// Staged composition layer: capabilities authorize the actor; entitlements
// authorize the space. Neither implies that a device can perform an action.
const resources=Object.freeze({
 spaces:{capability:'spaces',modules:['condo.management']},
 roles:{capability:'people',modules:['condo.residents']},
 assignments:{capability:'people',modules:['condo.residents']},
 'access-points':{capability:'condo.access',modules:['condo.access']},
 policies:{capability:'condo.management',modules:['condo.management']},
 reservations:{capability:'condo.reservations',modules:['condo.reservations']},
 visits:{capability:'condo.visitors',modules:['condo.visitors']},
 'policy.reserve':{capability:'condo.reservations',modules:['condo.reservations']},
 'policy.invite':{capability:'condo.visitors',modules:['condo.visitors']},
 'policy.enter':{capability:'condo.access',modules:['condo.access']},
 'policy.remote_open':{capability:'condo.access',modules:['condo.access']},
 'assignment.invite':{capability:'condo.visitors',modules:['condo.visitors']},
});
const residentActions=Object.freeze({reserve:['condo.residents','condo.reservations'],invite:['condo.residents','condo.visitors'],remote_open:['condo.residents','condo.access']});
const denied=()=>{throw Object.assign(new Error('Operação não autorizada.'),{status:403,code:'COMMUNITY_DENIED'});};
export function communityEntitlements({withTenant,requireEnabledModules,requireCapability}){
 if([withTenant,requireEnabledModules,requireCapability].some(fn=>typeof fn!=='function'))throw new Error('Community entitlement dependencies are required');
 async function modules(session,ids){return withTenant(session,c=>requireEnabledModules(c,session,ids));}
 async function manager(session,resource,write){
  const item=Object.hasOwn(resources,resource)?resources[resource]:null;
  if(!item||!['owner','admin'].includes(session?.role)||session?.user?.contextKind!=='organization'||typeof write!=='boolean')denied();
  requireCapability(session,`${item.capability}.${write?'write':'read'}`);
  await modules(session,item.modules);
 }
 async function resident(session,action){
  if(session?.role!=='end_user'||!Object.hasOwn(residentActions,action))denied();
  await modules(session,residentActions[action]);
 }
 async function features(session){
  if(session?.role!=='end_user')denied();
  const output={reserve:false,invite:false,remote_open:false};
  for(const action of Object.keys(output)){
   try{await resident(session,action);output[action]=true;}
   catch(error){if(error.code!=='MODULE_DISABLED')throw error;}
  }
  return output;
 }
 async function publicInvite(client,_scope,hash){
  if(typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))denied();
  const enabled=(await client.query('SELECT core.visit_invitation_enabled($1) AS enabled',[hash])).rows[0]?.enabled;
  if(enabled!==true)throw Object.assign(new Error('Convite indisponível.'),{status:403,code:'INVITATION_INVALID'});
 }
 return {requireCommunityEntitlement:manager,requireResidentEntitlement:resident,residentFeatures:features,requirePublicInviteEntitlement:publicInvite};
}
