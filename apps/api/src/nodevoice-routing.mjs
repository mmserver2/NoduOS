import {readFile} from 'node:fs/promises';
import {voipEnabled} from '../../../modules/condo-voip/runtime.mjs';

export function nodevoiceRouting({withTenant,send,readJson,sameOrigin,routeStore,routesFile,deskStore,turn,rateLimit=()=>{}}) {
 async function routes(){
  if(routeStore)return routeStore.routes();
  if(!routesFile)return [];
  const data=JSON.parse(await readFile(routesFile,'utf8'));
  return Array.isArray(data.routes)?data.routes.filter(route=>route.enabled===true):[];
 }
 async function eligible(c,r){
  if(!await voipEnabled(c))return false;
  // Static pilot routes predate provisioning; managed routes must have a
  // matching active request and a completed provisioning job.
  if(r.requestId){
   const confirmed=await c.query('SELECT voip.nodevoice_route_is_active($1,$2,$3,$4,$5,$6) AS active',[r.requestId,r.tenantId,r.contextId,r.personId,r.unitId,r.extension]);
   if(confirmed.rows[0]?.active!==true)return false;
  }
  const own=(await c.query('SELECT core.portal_self() AS data')).rows[0]?.data?.person?.id;
  if(own!==r.personId)return false;
  const result=await c.query(`SELECT p.id FROM ops.people p
   WHERE p.id=$1 AND p.tenant_id=$2 AND p.context_id=$3 AND p.unit_id=$4
   AND p.status='active' AND (p.valid_from IS NULL OR p.valid_from<=now()) AND (p.valid_until IS NULL OR p.valid_until>now())
   AND EXISTS(SELECT 1 FROM community.assignments a WHERE a.person_id=p.id AND a.tenant_id=p.tenant_id AND a.context_id=p.context_id AND a.location_id=$4 AND a.status='active' AND a.valid_from<=now() AND (a.valid_until IS NULL OR a.valid_until>now()))`,[r.personId,r.tenantId,r.contextId,r.unitId]);
  return result.rowCount===1;
 }
 async function preference(c,session){
  const result=await c.query('SELECT enabled FROM voip.user_intercom_preferences WHERE tenant_id=$1 AND context_id=$2 AND user_id=$3',[session.tenantId,session.contextId,session.userId]);
  return result.rows[0]?.enabled===true;
 }
 async function deskFor(session){
  if(!deskStore)return null;
  const configured=await deskStore();
  const desks=Array.isArray(configured)?configured:(configured?[configured]:[]);
  const matches=desks.filter(d=>d&&d.enabled!==false&&d.tenantId===session.tenantId&&d.contextId===session.contextId&&d.userId===session.userId);
  if(matches.length!==1)return null;
  const desk=matches[0];
  if(!/^nv-[a-z0-9-]{1,40}$/.test(desk.endpoint||'')||typeof desk.password!=='string'||desk.password.length<24)return null;
  return withTenant(session,async c=>await voipEnabled(c)?desk:null);
 }
 return {
  async managementRoutes(session){
   return (await routes()).filter(r=>r.tenantId===session.tenantId&&r.contextId===session.contextId).map(r=>({unitId:r.unitId,unitName:r.unitName,personId:r.personId,extension:r.extension,status:'configured',readOnly:true}));
  },
  async resolveRoute(extension,callId,correlationId,contextId=null){
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(callId))return null;
   if(contextId!==null&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(contextId))return null;
   const matches=(await routes()).filter(r=>r.extension===extension&&(contextId===null||r.contextId===contextId));
   if(matches.length!==1)return null;
   const r=matches[0];
   if(!r || !/^nv-[a-z0-9-]{1,40}$/.test(r.endpoint) || !/^\d{8,15}$/.test(r.mobile))return null;
   const mobile=r.phoneFormat!=='international'&&/^\d{10,11}$/.test(r.mobile)?'55'+r.mobile:r.mobile;
   try{return await withTenant(r,async c=>{
    if(!await eligible(c,r))return null;
    const fallback=await c.query(`SELECT n.international_number FROM voip.unit_call_policies p
     JOIN voip.unit_contingency_phones n ON n.policy_id=p.id AND n.enabled=true
     WHERE p.tenant_id=$1 AND p.context_id=$2 AND p.unit_id=$3 AND p.dial_code=$4 AND p.enabled=true
     ORDER BY n.priority LIMIT 5`,[r.tenantId,r.contextId,r.unitId,extension]);
    const mobiles=fallback.rows.map(row=>row.international_number);
    if(mobiles.some(number=>!/^\d{8,15}$/.test(number)))return null;
    if(!mobiles.length)mobiles.push(mobile);
    await c.query(`INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES($1,$2,NULL,'nodevoice.call.routed','VoiceCall',$3,$4,$5::jsonb)`,[r.tenantId,r.contextId,callId,correlationId,JSON.stringify({origin:'nodevoice',unitId:r.unitId,personId:r.personId,route:extension,order:['portal','mobile'],physicalCommandsEnabled:false})]);
    return {callId,route:extension,unitName:r.unitName,appEndpoint:r.endpoint,mobile,mobiles,appTimeoutSeconds:20,mobileTimeoutSeconds:35,physicalCommandsEnabled:false};
  });}catch(error){if(error?.code==='42501'&&['Context denied','Portal only','No active person link'].includes(error.message))return null;throw error;}
  },
  async portal(req,res,url,session,correlationId){
  if(!['/v1/portal/voice','/v1/portal/voice/ice','/v1/portal/voice/preference'].includes(url.pathname))return false;
  if(session.role!=='end_user'){send(res,403,{error:{code:'VOICE_DENIED',message:'Interfonia indisponível.'}},correlationId);return true;}
  if(url.pathname.endsWith('/preference')){
   if(req.method!=='POST'){send(res,405,{error:{code:'METHOD_NOT_ALLOWED',message:'Método não permitido.'}},correlationId);return true;}
   sameOrigin(req);const body=await readJson(req);if(typeof body?.enabled!=='boolean'){send(res,400,{error:{code:'VALIDATION_ERROR',message:'Preferência de interfone inválida.'}},correlationId);return true;}
   const available=await deskFor(session)||await withTenant(session,async c=>{for(const item of (await routes()).filter(item=>item.tenantId===session.tenantId&&item.contextId===session.contextId&&item.userId===session.userId))if(await eligible(c,item))return item;return null;});
   if(!available){send(res,403,{error:{code:'VOICE_DENIED',message:'Interfonia indisponível.'}},correlationId);return true;}
   await withTenant(session,async c=>{await c.query(`INSERT INTO voip.user_intercom_preferences(tenant_id,context_id,user_id,enabled) VALUES($1,$2,$3,$4) ON CONFLICT(tenant_id,context_id,user_id) DO UPDATE SET enabled=EXCLUDED.enabled,updated_at=now()`,[session.tenantId,session.contextId,session.userId,body.enabled]);await c.query(`INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES($1,$2,$3::uuid,'nodevoice.preference.changed','UserIntercomPreference',($3::uuid)::text,$4,$5::jsonb)`,[session.tenantId,session.contextId,session.userId,correlationId,JSON.stringify({enabled:body.enabled})]);});
   send(res,200,{enabled:body.enabled},correlationId);return true;
  }
  if(req.method!=='GET'){send(res,405,{error:{code:'METHOD_NOT_ALLOWED',message:'Método não permitido.'}},correlationId);return true;}
   const desk=await deskFor(session);
   const candidates=(await routes()).filter(r=>r.tenantId===session.tenantId && r.contextId===session.contextId && r.userId===session.userId);
   const r=desk||await withTenant(session,async c=>{for(const item of candidates)if(await eligible(c,item))return item;return null;});
   if(url.pathname.endsWith('/ice')){
    if(!r){send(res,403,{error:{code:'VOICE_DENIED',message:'Interfonia indisponível.'}},correlationId);return true;}
    rateLimit('nodevoice-turn:'+session.tenantId+':'+session.contextId+':'+session.userId,4,60000);
    if(!turn?.configured){send(res,503,{error:{code:'TURN_NOT_CONFIGURED',message:'Áudio externo ainda não configurado.'}},correlationId);return true;}
    send(res,200,await turn.credentials(),correlationId);return true;
   }
   if(desk){
    const targets=(await routes()).filter(item=>item.tenantId===session.tenantId&&item.contextId===session.contextId).map(item=>({extension:item.extension,unitName:item.unitName}));
    const enabled=await withTenant(session,c=>preference(c,session));
    send(res,200,{available:true,enabled,mode:'desk',unitName:desk.unitName||'Portaria',username:desk.endpoint,password:desk.password,sipDomain:'nodevoice.local',websocketPath:'/nodevoice/ws',deskTargets:targets,pilot:true,turnConfigured:turn?.configured===true},correlationId);return true;
   }
   const enabled=r?await withTenant(session,c=>preference(c,session)):false;
   const residentTargets=r?(await routes()).filter(item=>item.tenantId===session.tenantId&&item.contextId===session.contextId&&item.endpoint!==r.endpoint&&/^\d{1,6}$/.test(item.extension||'')).map(item=>({extension:item.extension,unitName:item.unitName})):[];
   send(res,200,r?{available:true,enabled,mode:'resident',unitName:r.unitName,username:r.endpoint,password:r.password,sipDomain:'nodevoice.local',websocketPath:'/nodevoice/ws',porterExtension:'7000',residentTargets,pilot:true,turnConfigured:turn?.configured===true}:{available:false},correlationId);
   return true;
  }
 };
}

