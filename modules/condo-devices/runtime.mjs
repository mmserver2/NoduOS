import {randomUUID} from "node:crypto";
// Caller provides a tenant-scoped transaction spanning idempotency, insert and audit.
export async function importDevice(client,scope,input,{saveSecret,audit}) {
  const {condominiumId,ipAddress,name,kind,vendor,model,profileId,protocol,scheme,port}=input;
  // Serialize by scoped IP even when callers choose different idempotency keys.
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[JSON.stringify([scope.tenantId,scope.contextId,condominiumId,ipAddress])]);
  const existing=await client.query("SELECT id FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND ip_address=$4",[scope.tenantId,scope.contextId,condominiumId,ipAddress]);
  if(existing.rowCount)throw Object.assign(new Error("Equipamento já cadastrado neste endereço"),{status:409,code:"DEVICE_ALREADY_EXISTS"});
  const id=randomUUID();const secretRef=await saveSecret(id);
  const created=await client.query("INSERT INTO ops.devices(id,tenant_id,context_id,condominium_id,name,kind,status,ip_address,vendor,device_model,profile_id,integration_protocol,api_scheme,api_port,credential_secret_ref) VALUES($1,$2,$3,$4,$5,$6,'offline',$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id,name,kind,status,ip_address,vendor,device_model,profile_id,integration_protocol,api_scheme,api_port,created_at",[id,scope.tenantId,scope.contextId,condominiumId,name,kind,ipAddress,vendor,model,profileId,protocol,scheme,port,secretRef]);
  await audit(id,{condominiumId,ipAddress,vendor,model,profileId,protocol,hasCredential:Boolean(secretRef)});
  return {status:201,body:created.rows[0]};
}
