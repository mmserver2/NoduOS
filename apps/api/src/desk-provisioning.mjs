// Internal bridge adapter. The approval and the target membership must still
// be valid at both dequeue and completion; return no secret to the UI.
export function deskProvisioning({store,isEligible}){
 if(!store||typeof isEligible!=='function')throw Error('INVALID_DESK_PROVISIONING');
 return {
  async pendingDesks(){
   const result=[];
   for(const desk of await store.list()){
    if(desk.enabled||!desk.approvedBy)continue;
    if(await isEligible(desk))result.push({tenantId:desk.tenantId,contextId:desk.contextId,endpoint:desk.endpoint,password:desk.password});
    if(result.length===100)break;
   }
   return result;
  },
  async verifyDesk(endpoint){return store.activate(endpoint,isEligible)},
  async authorizeDesk(contextId,endpoint){
   const matches=(await store.list()).filter(d=>d.enabled===true&&d.contextId===contextId&&d.endpoint===endpoint);
   if(matches.length!==1)return false;
   return await isEligible(matches[0])===true;
  }
 };
}
