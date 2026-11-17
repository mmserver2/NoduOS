import {requireEnabledModules} from '../../apps/api/src/wizard-security.mjs';
import {normalizeVoicePhone} from './voice-phone.mjs';

export async function voipEnabled(client){
 try{await requireEnabledModules(client,null,['condo.voip']);return true;}
 catch(error){if(error.code==='MODULE_DISABLED')return false;throw error;}
}

export function extensionInput(body){
 const reject=()=>{throw Object.assign(new Error('Confira a unidade, o morador, o ramal e o telefone.'),{status:400,code:'VOIP_INPUT_INVALID'});};
 if(!body||typeof body!=='object'||Array.isArray(body))reject();
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const name=typeof body.name==='string'?body.name.trim():'';
 const dialCode=typeof body.dialCode==='string'?body.dialCode.trim():'';
 if(!uuid.test(body.unitId||'')||!uuid.test(body.personId||'')||name.length<2||name.length>120||!/^\d{1,6}$/.test(dialCode))reject();
 if(Object.keys(body).some(k=>!['name','unitId','personId','dialCode','mobile','countryCode'].includes(k)))reject();
 const phone=normalizeVoicePhone(body.mobile,body.countryCode===undefined?'55':body.countryCode);
 return {name,unitId:body.unitId,personId:body.personId,dialCode,mobile:phone.national,countryCode:phone.countryCode,internationalMobile:phone.international};
}

export function voipHandler({withTenant,readJson,send,fail,idempotent,randomUUID,audit,sameOrigin,requireCapability,pilotRoutes,stageProvisioning=async()=>{},removeProvisioning=async()=>{}}){
 return async(req,res,url,session,correlationId)=>{
  const license=/^\/v1\/hierarchy\/([0-9a-f-]{36})\/voip$/i.exec(url.pathname);
  if(license){
   if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(license[1]))fail(400,'VOIP_INPUT_INVALID','Identificador inválido.');
   try{const data=await withTenant(session,async c=>(await c.query('SELECT voip.child_license($1,NULL,NULL,$2) AS data',[license[1],correlationId])).rows[0].data);send(res,200,data,correlationId);return true;}
   catch(error){if(error.code==='42501')fail(403,'VOIP_LICENSE_DENIED','Acesso não autorizado a este ambiente.');throw error;}
  }
  const cancel=/^\/v1\/voip\/extensions\/([0-9a-f-]{36})\/cancel$/i.exec(url.pathname);
  if(!cancel&&!['/v1/voip','/v1/voip/options','/v1/voip/extensions'].includes(url.pathname))return false;
  requireCapability(session,'condo.voip.read');
  const isWrite=req.method==='POST';
  if(isWrite){requireCapability(session,'condo.voip.write');sameOrigin(req);}
  if(req.method!=='GET'&&!isWrite)fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  const body=isWrite?await readJson(req):null;
  const input=isWrite&&!cancel?extensionInput(body):null;
  const response=await withTenant(session,async c=>{
   await requireEnabledModules(c,session,['condo.voip']);
   if(cancel){
    if(!isWrite)fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cancel[1])||!body||!Number.isSafeInteger(body.version)||body.version<1)fail(400,'VOIP_INPUT_INVALID','Recarregue o cadastro antes de cancelar.');
    return idempotent(c,req,session,'voip.extension.cancel',{id:cancel[1],version:body.version},async()=>{
     const changed=await c.query("UPDATE voip.extension_requests SET status='cancelled',version=version+1 WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND version=$4 AND status='pending' RETURNING id,status,version",[cancel[1],session.tenantId,session.contextId,body.version]);
     if(!changed.rowCount)fail(409,'VERSION_CONFLICT','Cadastro indisponível ou já alterado. Atualize a lista.');
     await removeProvisioning(cancel[1]);
     await audit(c,session,'voip.extension.cancelled','VoipExtensionRequest',cancel[1],correlationId,{});
     return {status:200,body:changed.rows[0]};
    });
   }
   if(url.pathname==='/v1/voip'&&req.method==='GET'){
    const pending=(await c.query('SELECT id,unit_id,person_id,display_name,dial_code,mobile,mobile_country_code,status,created_at,version FROM voip.extension_requests WHERE tenant_id=$1 AND context_id=$2 ORDER BY created_at DESC LIMIT 200',[session.tenantId,session.contextId])).rows;
    const pilot=await pilotRoutes(session);
    return {status:200,body:{pilot,pending,provisioningMode:'registration'}};
   }
   if(url.pathname==='/v1/voip/options'&&req.method==='GET'){
    const result=(await c.query(`SELECT p.id,p.name,p.unit_id,s.name AS unit_name FROM ops.people p JOIN ops.spaces s ON s.id=p.unit_id AND s.tenant_id=p.tenant_id AND s.context_id=p.context_id WHERE p.tenant_id=$1 AND p.context_id=$2 AND p.status='active' AND s.status='active' ORDER BY s.name,p.name LIMIT 1000`,[session.tenantId,session.contextId])).rows;
    return {status:200,body:{people:result}};
   }
   if(url.pathname!=='/v1/voip/extensions'||!isWrite)fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   const person=(await c.query(`SELECT id FROM ops.people WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND unit_id=$4 AND status='active'`,[input.personId,session.tenantId,session.contextId,input.unitId])).rows[0];
   if(!person)fail(403,'VOIP_RECIPIENT_DENIED','Selecione um morador ativo desta unidade.');
   const profile=(await c.query('SELECT core.person_profile_summary($1) AS data',[input.personId])).rows[0]?.data;
   if(!profile?.portal?.linked)fail(409,'VOIP_PORTAL_REQUIRED','Vincule o morador ao portal antes de cadastrar seu ramal.');
   // A chamada WebRTC é entregue ao portal de uma pessoa específica. A associação
   // explícita evita ativar um ramal que não possa ser encontrado pelo app do morador.
   const portalLink=(await c.query('SELECT voip.person_portal_user($1,$2) AS user_id',[input.personId,input.unitId])).rows[0];
   if(!portalLink?.user_id)fail(409,'VOIP_PORTAL_REQUIRED','Vincule o morador ao portal antes de cadastrar seu ramal.');
   const pilot=await pilotRoutes(session);
   if(pilot.some(r=>r.extension===input.dialCode))fail(409,'VOIP_DIAL_CONFLICT','Este número já pertence a um ramal configurado.');
   try{
    const outcome=await idempotent(c,req,session,'voip.extension.request',input,async()=>{
     await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,8172))",['voip:'+session.contextId]);
     const count=(await c.query("SELECT count(*)::integer AS count FROM voip.extension_requests WHERE tenant_id=$1 AND context_id=$2 AND status='pending'",[session.tenantId,session.contextId])).rows[0].count;
     if(count>=100)fail(409,'VOIP_REQUEST_LIMIT','O limite inicial é de 100 cadastros pendentes por ambiente.');
     const id=randomUUID();
     const created=(await c.query(`INSERT INTO voip.extension_requests(id,tenant_id,context_id,unit_id,person_id,display_name,dial_code,mobile,mobile_country_code,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,display_name,dial_code,status,version`,[id,session.tenantId,session.contextId,input.unitId,input.personId,input.name,input.dialCode,input.mobile,input.countryCode,session.userId])).rows[0];
     await c.query('SELECT voip.enqueue_provisioning($1)',[id]);
     await stageProvisioning({requestId:id,tenantId:session.tenantId,contextId:session.contextId,unitId:input.unitId,personId:input.personId,userId:portalLink.user_id,name:input.name,dialCode:input.dialCode,mobile:input.internationalMobile});
     await audit(c,session,'voip.extension.requested','VoipExtensionRequest',id,correlationId,{unitId:input.unitId,personId:input.personId,dialCode:input.dialCode});
     return {status:201,body:created};
    });return outcome;
   }catch(error){if(error.code==='23505')fail(409,'VOIP_DIAL_CONFLICT','Já existe um cadastro pendente com esse ramal ou destinatário.');throw error;}
  });send(res,response.status,response.body,correlationId);return true;
 };
}
