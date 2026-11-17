import {communityDecision,communityDecisionForWindow,reservationInterval,communityInstant} from './community-policy.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reject=(code,message,status=403)=>{throw Object.assign(new Error(message),{code,status});};

export async function listCommunityResidentBindings(client,session){
 if(session?.role!=='end_user'||!uuid.test(session.tenantId||'')||!uuid.test(session.contextId||''))reject('COMMUNITY_DENIED','Operação não autorizada.');
 const own=(await client.query('SELECT core.portal_self() AS data')).rows[0]?.data?.person?.id;
 if(!uuid.test(own||''))reject('COMMUNITY_DENIED','Vínculo indisponível.');
 return (await client.query(`SELECT a.id,r.name AS role_name,s.name AS space_name,a.can_invite,a.valid_from,a.valid_until FROM community.assignments a JOIN ops.people p ON p.id=a.person_id AND p.tenant_id=a.tenant_id AND p.context_id=a.context_id JOIN community.roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id AND r.context_id=a.context_id JOIN ops.spaces s ON s.id=a.location_id AND s.tenant_id=a.tenant_id AND s.context_id=a.context_id WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.person_id=$3 AND a.status='active' AND p.status='active' AND r.status='active' AND s.status='active' AND a.valid_from<=now() AND (a.valid_until IS NULL OR a.valid_until>now()) ORDER BY s.name,r.name,a.id LIMIT 200`,[session.tenantId,session.contextId,own])).rows;
}

export async function listCommunityResidentOptions(client,session,now,features){
 if(session?.role!=='end_user'||!uuid.test(session.tenantId||'')||!uuid.test(session.contextId||'')||communityInstant(now)===null)reject('COMMUNITY_DENIED','Operação não autorizada.');
 if(typeof features?.reserve!=='boolean'||typeof features?.invite!=='boolean')reject('COMMUNITY_DENIED','Capacidades indisponíveis.');
 const own=(await client.query('SELECT core.portal_self() AS data')).rows[0]?.data?.person?.id;
 if(!uuid.test(own||''))reject('COMMUNITY_DENIED','Vínculo indisponível.');
 const p=(await client.query('SELECT id,tenant_id,context_id,status,actions_configured FROM ops.people WHERE id=$1 AND tenant_id=$2 AND context_id=$3',[own,session.tenantId,session.contextId])).rows[0];
 if(!p||p.status!=='active')reject('COMMUNITY_DENIED','Vínculo indisponível.');
 const scope=[session.tenantId,session.contextId];
 const bindings=(await client.query(`SELECT a.tenant_id AS "tenantId",a.context_id AS "contextId",a.person_id AS "personId",a.role_id AS "roleId",a.location_id AS "spaceId",a.can_invite AS "canInvite",a.status,a.valid_from AS "validFrom",a.valid_until AS "validUntil" FROM community.assignments a JOIN community.roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id AND r.context_id=a.context_id AND r.status='active' WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.person_id=$3`,[...scope,own])).rows;
 const policies=(await client.query(`SELECT tenant_id AS "tenantId",context_id AS "contextId",role_id AS "roleId",person_id AS "personId",location_id AS "resourceId",binding_location_id AS "bindingSpaceId",action,effect,status,valid_from AS "validFrom",valid_until AS "validUntil" FROM community.policies WHERE tenant_id=$1 AND context_id=$2 AND action IN ('reserve','invite')`,scope)).rows;
 const spaces=(await client.query(`SELECT l.id,l.tenant_id,l.context_id,s.name,s.status,l.capacity FROM community.locations l JOIN ops.spaces s ON s.id=l.id AND s.tenant_id=l.tenant_id AND s.context_id=l.context_id WHERE l.tenant_id=$1 AND l.context_id=$2 AND s.status='active' ORDER BY s.name,l.id LIMIT 200`,scope)).rows;
 const person={id:p.id,tenantId:p.tenant_id,contextId:p.context_id,status:p.status,actionsConfigured:p.actions_configured};
 return spaces.flatMap(space=>{
  const resource={id:space.id,tenantId:space.tenant_id,contextId:space.context_id,status:space.status};
  const common={tenantId:session.tenantId,contextId:session.contextId,person,resource,bindings,policies,at:now};
  const canReserve=features.reserve&&communityDecision({...common,action:'reserve'}).allowed;
  const canInvite=features.invite&&communityDecision({...common,action:'invite',relatedSpaceId:space.id}).allowed;
  return canReserve||canInvite?[{id:space.id,name:space.name,capacity:space.capacity,canReserve,canInvite}]:[];
 });
}

// Caller must pass a verified portal session and an already-open transaction.
// Configuration writers must use the same context advisory lock. Until all
// writers do, this module must not be exposed or used to actuate devices.
async function resolveDecision(client,session,locationId,action,relatedSpaceId,at,start,end){
 if(session?.role!=='end_user'||!uuid.test(session.tenantId||'')||!uuid.test(session.contextId||'')||!uuid.test(locationId||''))reject('COMMUNITY_DENIED','Operação não autorizada.');
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,740162))',[session.contextId]);
 const own=(await client.query('SELECT core.portal_self() AS data')).rows[0]?.data?.person?.id;
 if(!uuid.test(own||''))reject('COMMUNITY_DENIED','Vínculo indisponível.');
 const p=(await client.query('SELECT id,tenant_id,context_id,status,actions_configured FROM ops.people WHERE id=$1 AND tenant_id=$2 AND context_id=$3',[own,session.tenantId,session.contextId])).rows[0];
 // The capacity trigger locks the location under its narrowly scoped owner;
 // a resident-facing query must not require UPDATE privilege on locations.
 const l=(await client.query('SELECT l.id,l.tenant_id,l.context_id,s.status,l.capacity FROM community.locations l JOIN ops.spaces s ON s.tenant_id=l.tenant_id AND s.context_id=l.context_id AND s.id=l.id WHERE l.id=$1 AND l.tenant_id=$2 AND l.context_id=$3',[locationId,session.tenantId,session.contextId])).rows[0];
 if(!p||!l)reject('COMMUNITY_DENIED','Local ou pessoa indisponível.');
 const assignments=(await client.query(`SELECT a.tenant_id AS "tenantId",a.context_id AS "contextId",a.person_id AS "personId",a.role_id AS "roleId",a.location_id AS "spaceId",a.can_invite AS "canInvite",a.status,a.valid_from AS "validFrom",a.valid_until AS "validUntil" FROM community.assignments a JOIN community.roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id AND r.context_id=a.context_id AND r.status='active' WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.person_id=$3`,[session.tenantId,session.contextId,own])).rows;
 const policies=(await client.query(`SELECT tenant_id AS "tenantId",context_id AS "contextId",role_id AS "roleId",person_id AS "personId",location_id AS "resourceId",binding_location_id AS "bindingSpaceId",action,effect,status,valid_from AS "validFrom",valid_until AS "validUntil" FROM community.policies WHERE tenant_id=$1 AND context_id=$2 AND location_id=$3 AND action=$4`,[session.tenantId,session.contextId,locationId,action])).rows;
 const decision={tenantId:session.tenantId,contextId:session.contextId,person:{id:p.id,tenantId:p.tenant_id,contextId:p.context_id,status:p.status,actionsConfigured:p.actions_configured},resource:{id:l.id,tenantId:l.tenant_id,contextId:l.context_id,status:l.status},action,bindings:assignments,policies,relatedSpaceId};
 if(!communityDecision({...decision,at}).allowed||!communityDecisionForWindow(decision,start,end).allowed)reject('COMMUNITY_DENIED','Você não tem permissão para este local e período.');
 return {personId:own,capacity:l.capacity};
}

export async function authorizeCommunityReservation(client,session,command,now){
 const start=communityInstant(command?.start),end=communityInstant(command?.end),at=communityInstant(now);
 if(start===null||end===null||at===null||start<at||end<=start)reject('VALIDATION_ERROR','Confira o período da reserva.',400);
 const verified=await resolveDecision(client,session,command.locationId,'reserve',undefined,now,command.start,command.end);
 const interval=reservationInterval({start:command.start,end:command.end,people:command.people,capacity:verified.capacity});
 if(!interval)reject('VALIDATION_ERROR','Confira o período e a capacidade.',400);
 return {personId:verified.personId,interval};
}
export async function reserveCommunityLocation(client,session,command,{id,now}){
 if(!uuid.test(id||''))reject('VALIDATION_ERROR','Operação inválida.',400);
 const {personId,interval}=await authorizeCommunityReservation(client,session,command,now);
 try{
  await client.query(`INSERT INTO community.reservations(id,tenant_id,context_id,location_id,person_id,starts_at,ends_at,people_count,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'pending')`,[id,session.tenantId,session.contextId,command.locationId,personId,interval.start,interval.end,interval.people]);
 }catch(error){if(error.code==='23P01')reject('RESERVATION_CONFLICT','O local já está reservado nesse período.',409);throw error;}
 return {id,status:'pending'};
}

// Only the hash is persisted. The transport must create a high-entropy secret,
// display it once, rate-limit redemption, and never log or store the secret.
// This records an invitation only: it must not be represented as physical
// access until registration, authorization and equipment confirmation exist.
export async function authorizeCommunityVisit(client,session,command,now){
 const name=typeof command?.visitorName==='string'?command.visitorName.trim():'';
 const start=communityInstant(command?.start),end=communityInstant(command?.end),at=communityInstant(now),expires=communityInstant(command?.tokenExpiresAt);
 if(!name||name.length>120||start===null||end===null||at===null||expires===null||start<at||end<=start||expires<=at||expires>end||expires>at+48*60*60*1000)reject('VALIDATION_ERROR','Confira o visitante e o período do convite.',400);
 const verified=await resolveDecision(client,session,command.locationId,'invite',command.locationId,now,command.start,command.end);
 return {name,start,end,expires,personId:verified.personId};
}
export async function inviteCommunityVisit(client,session,command,{id,tokenHash,now}){
 if(!uuid.test(id||'')||typeof tokenHash!=='string'||!/^[a-f0-9]{64}$/.test(tokenHash))reject('VALIDATION_ERROR','Operação inválida.',400);
 const {name,start,end,expires,personId}=await authorizeCommunityVisit(client,session,command,now);
 await client.query(`INSERT INTO community.visits(id,tenant_id,context_id,location_id,responsible_person_id,visitor_name,token_hash,token_expires_at,starts_at,ends_at,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'invited')`,[id,session.tenantId,session.contextId,command.locationId,personId,name,tokenHash,new Date(expires).toISOString(),new Date(start).toISOString(),new Date(end).toISOString()]);
 await client.query('SELECT core.register_visit_invitation($1,$2)',[tokenHash,id]);
 return {id,status:'invited'};
}

export async function requireCommunityReservationOwner(client,session,id){
 if(session?.role!=='end_user'||!uuid.test(session.tenantId||'')||!uuid.test(session.contextId||'')||!uuid.test(id||''))reject('COMMUNITY_DENIED','Operação não autorizada.');
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,740162))',[session.contextId]);
 const person=(await client.query('SELECT core.portal_self() AS data')).rows[0]?.data?.person?.id;
 if(!uuid.test(person||''))reject('COMMUNITY_DENIED','Vínculo indisponível.');
 const owned=await client.query('SELECT id FROM community.reservations WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND person_id=$4',[id,session.tenantId,session.contextId,person]);
 if(owned.rows.length!==1)reject('COMMUNITY_DENIED','Reserva indisponível.');
 return person;
}
// Only pending requests with no unresolved credential can be withdrawn here.
// Confirmed reservations need the separate durable revocation workflow.
export async function withdrawPendingCommunityReservation(client,session,id){
 const person=await requireCommunityReservationOwner(client,session,id);
 const result=await client.query(`UPDATE community.reservations r SET status='cancelled' WHERE r.id=$1 AND r.tenant_id=$2 AND r.context_id=$3 AND r.person_id=$4 AND r.status='pending' AND NOT EXISTS(SELECT 1 FROM community.access_authorizations a WHERE a.tenant_id=r.tenant_id AND a.context_id=r.context_id AND a.reservation_id=r.id AND (a.desired_state<>'revoked' OR a.observed_state<>'revoked')) RETURNING r.id`,[id,session.tenantId,session.contextId,person]);
 if(result.rows.length!==1)reject('RESERVATION_NOT_WITHDRAWABLE','Reserva indisponível ou não pode ser retirada por esta operação.',409);
 return {id,status:'cancelled'};
}

export async function requireCommunityVisitOwner(client,session,id){
 if(session?.role!=='end_user'||!uuid.test(session.tenantId||'')||!uuid.test(session.contextId||'')||!uuid.test(id||''))reject('COMMUNITY_DENIED','Operação não autorizada.');
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,740162))',[session.contextId]);
 const person=(await client.query('SELECT core.portal_self() AS data')).rows[0]?.data?.person?.id;
 if(!uuid.test(person||''))reject('COMMUNITY_DENIED','Vínculo indisponível.');
 const owned=await client.query('SELECT id FROM community.visits WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND responsible_person_id=$4',[id,session.tenantId,session.contextId,person]);
 if(owned.rows.length!==1)reject('COMMUNITY_DENIED','Visita indisponível.');
 return person;
}
// Closing the visit records revocation intent through the database trigger.
// It never asserts that an offline device has removed the credential.
export async function cancelUnregisteredCommunityVisit(client,session,id){
 const person=await requireCommunityVisitOwner(client,session,id);
 const result=await client.query(`UPDATE community.visits v SET status='cancelled' WHERE v.id=$1 AND v.tenant_id=$2 AND v.context_id=$3 AND v.responsible_person_id=$4 AND v.status IN ('invited','registered') RETURNING v.token_hash`,[id,session.tenantId,session.contextId,person]);
 if(result.rows.length!==1)reject('VISIT_NOT_CANCELLABLE','Esta visita precisa de reconciliação antes do cancelamento.',409);
 await client.query('SELECT core.remove_visit_invitation($1,$2)',[result.rows[0].token_hash,id]);
 return {id,status:'cancelled'};
}
