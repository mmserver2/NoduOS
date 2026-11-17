import {authorizeCommunityReservation,authorizeCommunityVisit,inviteCommunityVisit,listCommunityResidentOptions,listCommunityResidentBindings,reserveCommunityLocation,requireCommunityVisitOwner,cancelUnregisteredCommunityVisit,requireCommunityReservationOwner,withdrawPendingCommunityReservation} from './community-resident.mjs';
import {deriveVisitToken,visitTokenHash} from './community-invite-token.mjs';

// Staged adapter only. It must not be registered until grants, policy writers,
// session allowlists, module entitlements and recovery have all been reviewed.
export function communityPortalHandler({withTenant,readJson,send,fail,idempotent,randomUUID,audit,sameOrigin,requireResidentEntitlement,residentFeatures,inviteKey,clock=()=>new Date().toISOString()}){
 if(typeof requireResidentEntitlement!=='function'||typeof residentFeatures!=='function')throw new Error('Resident entitlement enforcement is required');
 return async function handle(req,res,url,session,correlationId){
  const withdrawal=url.pathname.match(/^\/v1\/community\/me\/reservations\/([0-9a-f-]{36})\/withdraw$/i);
  if(withdrawal){
   if(session?.role!=='end_user')fail(403,'COMMUNITY_DENIED','Disponível apenas no portal do morador.');
   if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   sameOrigin(req);const reservationId=withdrawal[1];
   const outcome=await withTenant(session,async c=>{
    await requireCommunityReservationOwner(c,session,reservationId);
    return idempotent(c,req,session,'community.reservation.withdraw',{reservationId},async()=>{
     const result=await withdrawPendingCommunityReservation(c,session,reservationId);
     await audit(c,session,'community.reservation.withdrawn','CommunityReservation',reservationId,correlationId,{});
     return {status:200,body:result};
    });
   });
   send(res,outcome.status,outcome.body,correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return true;
  }
  const cancellation=url.pathname.match(/^\/v1\/community\/me\/visits\/([0-9a-f-]{36})\/cancel$/i);
  if(cancellation){
   if(session?.role!=='end_user')fail(403,'COMMUNITY_DENIED','Disponível apenas no portal do morador.');
   if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   sameOrigin(req);const visitId=cancellation[1];
   // Cleanup remains available even if the visit module was disabled.
   const outcome=await withTenant(session,async c=>{
    await requireCommunityVisitOwner(c,session,visitId);
    return idempotent(c,req,session,'community.visit.cancel',{visitId},async()=>{
     const result=await cancelUnregisteredCommunityVisit(c,session,visitId);
     await audit(c,session,'community.visit.cancelled','CommunityVisit',visitId,correlationId,{});
     return {status:200,body:result};
    });
   });
   send(res,outcome.status,outcome.body,correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return true;
  }
  if(!['/v1/community/me/options','/v1/community/me/bindings','/v1/community/me/reservations','/v1/community/me/visits'].includes(url.pathname))return false;
  if(session?.role!=='end_user')fail(403,'COMMUNITY_DENIED','Disponível apenas no portal do morador.');
  if(url.pathname.endsWith('/bindings')){
   if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   const items=await withTenant(session,c=>listCommunityResidentBindings(c,session));send(res,200,{items},correlationId);return true;
  }
  if(url.pathname.endsWith('/visits')){
   if(req.method==='GET'){
    const items=await withTenant(session,async c=>{
     const person=(await c.query('SELECT core.portal_self() AS data')).rows[0]?.data?.person?.id;
     if(!person)fail(403,'COMMUNITY_DENIED','Vínculo indisponível.');
     return (await c.query(`SELECT v.id,v.visitor_name,v.starts_at,v.ends_at,v.status,s.name AS location_name FROM community.visits v JOIN ops.spaces s ON s.id=v.location_id AND s.tenant_id=v.tenant_id AND s.context_id=v.context_id WHERE v.tenant_id=$1 AND v.context_id=$2 AND v.responsible_person_id=$3 ORDER BY v.starts_at DESC LIMIT 200`,[session.tenantId,session.contextId,person])).rows;
    });
    send(res,200,{items},correlationId);return true;
   }
   if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   await requireResidentEntitlement(session,'invite');sameOrigin(req);
   if(typeof inviteKey!=='string'||!/^[a-f0-9]{64}$/i.test(inviteKey))fail(503,'COMMUNITY_NOT_READY','Convites de visita ainda não estão configurados.');
   const body=await readJson(req),command={locationId:body.locationId,visitorName:body.visitorName,start:body.start,end:body.end,tokenExpiresAt:body.tokenExpiresAt};
   const secret=deriveVisitToken(inviteKey,session,req.headers['idempotency-key']),hash=visitTokenHash(secret),now=clock();
   const outcome=await withTenant(session,async c=>{
    await authorizeCommunityVisit(c,session,command,now);
    const result=await idempotent(c,req,session,'community.visit.create',command,async()=>{
     const created=await inviteCommunityVisit(c,session,command,{id:randomUUID(),tokenHash:hash,now});
     await audit(c,session,'community.visit.invited','CommunityVisit',created.id,correlationId,{});
     return {status:201,body:created};
    });
    const current=await c.query(`SELECT id FROM community.visits WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND token_hash=$4 AND status='invited' AND token_consumed_at IS NULL AND token_expires_at>$5::timestamptz`,[result.body.id,session.tenantId,session.contextId,hash,now]);
    if(current.rows.length!==1)fail(409,'INVITATION_UNAVAILABLE','Este convite não está mais disponível.');
    return result;
   });
   // Only this response contains the bearer secret; it is not persisted in the
   // idempotency response, audit log, query string or server logs.
   send(res,outcome.status,{...outcome.body,activationPath:`/visita/cadastro#convite=${secret}`},correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return true;
  }
  const isOptions=url.pathname.endsWith('/options');
  if(isOptions&&req.method==='GET'){
   const features=await residentFeatures(session);
   const items=await withTenant(session,c=>listCommunityResidentOptions(c,session,clock(),features));
   send(res,200,{items},correlationId);return true;
  }
  if(!isOptions&&req.method==='GET'){
   const items=await withTenant(session,async c=>{
    const person=(await c.query('SELECT core.portal_self() AS data')).rows[0]?.data?.person?.id;
    if(!person)fail(403,'COMMUNITY_DENIED','Vínculo indisponível.');
    return (await c.query(`SELECT r.id,r.starts_at,r.ends_at,r.people_count,r.status,s.name AS location_name FROM community.reservations r JOIN ops.spaces s ON s.id=r.location_id AND s.tenant_id=r.tenant_id AND s.context_id=r.context_id WHERE r.tenant_id=$1 AND r.context_id=$2 AND r.person_id=$3 ORDER BY r.starts_at DESC LIMIT 200`,[session.tenantId,session.contextId,person])).rows;
   });
   send(res,200,{items},correlationId);return true;
  }
  if(isOptions||req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  await requireResidentEntitlement(session,'reserve');sameOrigin(req);
  const body=await readJson(req),command={locationId:body.locationId,start:body.start,end:body.end,people:body.people};
  const now=clock();
  const outcome=await withTenant(session,async c=>{
   // Re-evaluate permissions before idempotent replay as well as execution.
   await authorizeCommunityReservation(c,session,command,now);
   return idempotent(c,req,session,'community.reservation.create',command,async()=>{
    const result=await reserveCommunityLocation(c,session,command,{id:randomUUID(),now});
    await audit(c,session,'community.reservation.requested','CommunityReservation',result.id,correlationId,{});
    return {status:201,body:result};
   });
  });
  send(res,outcome.status,outcome.body,correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return true;
 };
}
