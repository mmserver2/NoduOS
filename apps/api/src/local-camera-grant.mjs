// One-use camera permits carry only a hashed NodeOS session, never a password.
export function consumeLocalCameraGrant(grants,key,agent,cameraId,now=Date.now()){
 const grant=grants.get(key);
 if(!grant||grant.expiresAt<=now||grant.cameraId!==String(cameraId).toLowerCase()||
    grant.tenantId!==agent.tenant_id||grant.contextId!==agent.context_id||grant.condominiumId!==agent.condominium_id)return null;
 grants.delete(key);
 return grant;
}
