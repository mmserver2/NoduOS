import {createHmac} from "node:crypto";
export async function requireEnabledModules(client,scope,moduleIds) {
  const result=await client.query("SELECT module_id FROM core.effective_modules() WHERE module_id=ANY($1::text[])",[[...new Set(moduleIds)]]);
  const enabled=new Set(result.rows.map(row=>row.module_id));
  if(moduleIds.some(id=>!enabled.has(id)))throw Object.assign(new Error("Módulo não habilitado neste contexto"),{status:403,code:"MODULE_DISABLED"});
}
export function deviceCredentialInput(body,keyBase64) {
  const username=body.username ?? "";const password=body.password ?? "";
  if(typeof username!=="string"||typeof password!=="string"||username.length>120||password.length>256||Boolean(username)!==Boolean(password))throw Object.assign(new Error("Informe usuário e senha juntos, dentro dos limites"),{status:400,code:"DEVICE_CREDENTIAL_INVALID"});
  if(!password)return {username:"",password:"",credentialFingerprint:null};
  const key=Buffer.from(keyBase64||"","base64");
  if(key.length!==32)throw Object.assign(new Error("Cofre de credenciais indisponível"),{status:503,code:"DEVICE_SECRET_STORE_UNAVAILABLE"});
  // Keyed digest avoids putting low-entropy credential material in idempotency storage.
  return {username,password,credentialFingerprint:createHmac("sha256",key).update("device-import:v1:").update(JSON.stringify({username,password})).digest("hex")};
}
