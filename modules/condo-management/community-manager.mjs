import {communityInstant,communityDecision,communityDecisionForWindow} from './community-policy.mjs';

// These commands require an authenticated manager, an open transaction and
// an idempotent/audited transport. They are not exposed to HTTP on their own.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kinds=new Set(['building','unit','room','shared_area','parking','other']);
const actions=new Set(['enter','remote_open','invite','reserve']);
const fail=(code,message,status=400)=>{throw Object.assign(new Error(message),{code,status});};
const idOk=value=>typeof value==='string'&&uuid.test(value);
const optionalId=value=>value==null||idOk(value);
function requiredId(value){if(!idOk(value))fail('VALIDATION_ERROR','Identificador inválido.');return value;}
function label(value,max){if(typeof value!=='string'||!value.trim()||value.trim().length>max)fail('VALIDATION_ERROR','Confira o nome informado.');return value.trim();}
function times(start,end,required=false){
 const s=start==null?null:communityInstant(start),e=end==null?null:communityInstant(end);
 if((required&&s===null)||(start!=null&&s===null)||(end!=null&&e===null)||(s!==null&&e!==null&&e<=s))fail('VALIDATION_ERROR','Confira a vigência informada.');
 return [s===null?null:new Date(s).toISOString(),e===null?null:new Date(e).toISOString()];
}
export function requireCommunityManager(session){
 if(!['owner','admin'].includes(session?.role)||session?.user?.contextKind!=='organization'||!idOk(session?.tenantId)||!idOk(session?.contextId))fail('COMMUNITY_DENIED','Somente o gestor pode configurar este espaço.',403);
}
async function manager(client,session,id){
 requireCommunityManager(session);
 requiredId(id);
 // All policy writers and resident decisions use this lock, so a grant cannot
 // be changed between checking it and persisting a visit or reservation.
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,740162))',[session.contextId]);
}

export async function createCommunitySpace(client,session,input,id){
 await manager(client,session,id);
 const name=label(input?.name,120),kind=input?.kind,capacity=input?.capacity??null,parentId=input?.parentId??null;
 if(!kinds.has(kind)||!optionalId(parentId)||(capacity!==null&&(!Number.isSafeInteger(capacity)||capacity<1||capacity>100000)))fail('VALIDATION_ERROR','Confira o tipo, espaço superior e capacidade.');
 await client.query(`INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) VALUES($1,$2,$3,$4,'active')`,[id,session.tenantId,session.contextId,name]);
 await client.query(`INSERT INTO community.locations(id,tenant_id,context_id,parent_id,kind,capacity) VALUES($1,$2,$3,$4,$5,$6)`,[id,session.tenantId,session.contextId,parentId,kind,capacity]);
 return {id,name,kind,capacity,parentId,status:'active'};
}
export async function configureCommunitySpace(client,session,input,id){
 await manager(client,session,id);
 const kind=input?.kind,capacity=input?.capacity??null,parentId=input?.parentId??null;
 if(!kinds.has(kind)||!optionalId(parentId)||parentId===id||(capacity!==null&&(!Number.isSafeInteger(capacity)||capacity<1||capacity>100000)))fail('VALIDATION_ERROR','Confira o tipo, espaço superior e capacidade.');
 const result=await client.query(`UPDATE community.locations SET parent_id=$1,kind=$2,capacity=$3 WHERE id=$4 AND tenant_id=$5 AND context_id=$6 RETURNING id`,[parentId,kind,capacity,id,session.tenantId,session.contextId]);
 if(result.rows.length!==1)fail('COMMUNITY_NOT_FOUND','Espaço indisponível.',404);
 return {id,kind,capacity,parentId};
}
export async function createCommunityRole(client,session,input,id){
 await manager(client,session,id);
 const name=label(input?.name,80);
 await client.query(`INSERT INTO community.roles(id,tenant_id,context_id,name) VALUES($1,$2,$3,$4)`,[id,session.tenantId,session.contextId,name]);
 return {id,name,status:'active'};
}
export async function createCommunityAccessPoint(client,session,input,id){
 await manager(client,session,id);
 const name=label(input?.name,120),deviceId=input?.deviceId??null;
 if(!optionalId(deviceId))fail('VALIDATION_ERROR','Equipamento inválido.');
 // Draft points start inactive: wiring a device is not proof of capability,
 // or permission to send a physical open command.
 await client.query(`INSERT INTO community.access_points(id,tenant_id,context_id,name,device_id,status) VALUES($1,$2,$3,$4,$5,'inactive')`,[id,session.tenantId,session.contextId,name,deviceId]);
 return {id,name,deviceId,status:'inactive'};
}
export async function configureCommunityAccessPoint(client,session,input,id,profiles){
 await manager(client,session,id);
 const deviceId=input?.deviceId??null,cameraDeviceId=input?.cameraDeviceId??null;
 const doorNumber=input?.doorNumber??1,openingEnabled=input?.openingEnabled===true,mipDeviceAddress=input?.mipDeviceAddress??null;
 if(!optionalId(deviceId)||!optionalId(cameraDeviceId)||!Number.isInteger(doorNumber)||doorNumber<1||doorNumber>32||typeof input?.openingEnabled!=='boolean')fail('VALIDATION_ERROR','Confira a controladora, câmera e saída.');
 const ids=[deviceId,cameraDeviceId].filter(Boolean);
 const devices=ids.length?(await client.query(`SELECT id,kind,profile_id FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND id=ANY($3::uuid[])`,[session.tenantId,session.contextId,ids])).rows:[];
 if(devices.length!==new Set(ids).size)fail('COMMUNITY_REFERENCE_INVALID','Equipamento de outro ambiente ou indisponível.');
 const controller=devices.find(d=>d.id===deviceId),camera=devices.find(d=>d.id===cameraDeviceId);
 if(cameraDeviceId&&!['camera','nvr'].includes(camera?.kind))fail('VALIDATION_ERROR','Selecione uma câmera integrada neste ambiente.');
 const profile=controller?.profile_id?profiles(controller.profile_id):null;
 if(profile?.protocol==='intelbras-mip1000' && (!Number.isInteger(mipDeviceAddress)||mipDeviceAddress<1||mipDeviceAddress>26||doorNumber<1||doorNumber>8))fail('VALIDATION_ERROR','Informe o endereço MIP de 1 a 26 e a saída de 1 a 8.',400);
 if(deviceId&&(!['facial','access-control'].includes(controller?.kind)||profile?.status!=='ready'||!profile.features?.includes('door-control')))fail('DEVICE_NOT_HOMOLOGATED','A controladora não possui abertura remota homologada.',409);
 if(openingEnabled&&(!controller||!camera))fail('OPENING_NOT_READY','Associe uma controladora homologada e uma câmera antes de ativar.',409);
 const result=await client.query(`UPDATE community.access_points SET device_id=$1,camera_device_id=$2,door_number=$3,opening_enabled=$4,status=CASE WHEN $4 THEN 'active' ELSE status END,mip_device_address=$8 WHERE id=$5 AND tenant_id=$6 AND context_id=$7 RETURNING id,name,device_id,camera_device_id,door_number,opening_enabled,status,mip_device_address`,[deviceId,cameraDeviceId,doorNumber,openingEnabled,id,session.tenantId,session.contextId,profile?.protocol==='intelbras-mip1000'?mipDeviceAddress:null]);
 if(result.rowCount!==1)fail('COMMUNITY_NOT_FOUND','Ponto de acesso indisponível.',404);
 return result.rows[0];
}
export async function assignCommunityRole(client,session,input,id){
 await manager(client,session,id);
 const personId=requiredId(input?.personId),roleId=requiredId(input?.roleId),spaceId=requiredId(input?.spaceId);
 if(typeof input?.canInvite!=='boolean')fail('VALIDATION_ERROR','Informe se a pessoa pode convidar.');
 const [start,end]=times(input?.validFrom,input?.validUntil,true);
 await client.query(`INSERT INTO community.assignments(id,tenant_id,context_id,person_id,role_id,location_id,can_invite,valid_from,valid_until) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,session.tenantId,session.contextId,personId,roleId,spaceId,input.canInvite,start,end]);
 return {id,personId,roleId,spaceId,canInvite:input.canInvite,status:'active'};
}
export async function createCommunityPolicy(client,session,input,id){
 await manager(client,session,id);
 const roleId=requiredId(input?.roleId),locationId=input?.locationId??null,pointId=input?.accessPointId??null,bindingId=input?.bindingSpaceId??null,action=input?.action,effect=input?.effect;
 if(!optionalId(locationId)||!optionalId(pointId)||!optionalId(bindingId)||!actions.has(action)||!['allow','deny'].includes(effect)||((action==='invite'||action==='reserve')?(!locationId||pointId!==null):(!pointId||locationId!==null)))fail('VALIDATION_ERROR','Confira o destino e a ação da regra.');
 const [start,end]=times(input?.validFrom,input?.validUntil);
 await client.query(`INSERT INTO community.policies(id,tenant_id,context_id,role_id,location_id,access_point_id,binding_location_id,action,effect,valid_from,valid_until) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[id,session.tenantId,session.contextId,roleId,locationId,pointId,bindingId,action,effect,start,end]);
 return {id,roleId,locationId,accessPointId:pointId,action,effect,status:'active'};
}

// Booking confirmation is separate from device provisioning. An access grant
// must be reconciled independently and must never be inferred from this status.
export async function confirmCommunityReservation(client,session,id,now){
 await manager(client,session,id);
 const at=communityInstant(now);if(at===null)fail('VALIDATION_ERROR','Horário de confirmação inválido.');
 const scope=[session.tenantId,session.contextId];
 const row=(await client.query(`SELECT r.id,r.person_id,r.location_id,r.starts_at,r.ends_at,r.status,p.status AS person_status,p.actions_configured,s.status AS location_status FROM community.reservations r JOIN ops.people p ON p.id=r.person_id AND p.tenant_id=r.tenant_id AND p.context_id=r.context_id JOIN community.locations l ON l.id=r.location_id AND l.tenant_id=r.tenant_id AND l.context_id=r.context_id JOIN ops.spaces s ON s.id=l.id AND s.tenant_id=l.tenant_id AND s.context_id=l.context_id WHERE r.id=$1 AND r.tenant_id=$2 AND r.context_id=$3 FOR UPDATE OF r`,[id,...scope])).rows[0];
 if(!row||row.status!=='pending')fail('RESERVATION_NOT_CONFIRMABLE','Solicitação indisponível para confirmação.',409);
 const start=communityInstant(row.starts_at),end=communityInstant(row.ends_at);
 if(start===null||end===null||start<at||end<=start)fail('RESERVATION_NOT_CONFIRMABLE','O período da solicitação não está mais disponível.',409);
 const bindings=(await client.query(`SELECT a.tenant_id AS "tenantId",a.context_id AS "contextId",a.person_id AS "personId",a.role_id AS "roleId",a.location_id AS "spaceId",a.can_invite AS "canInvite",a.status,a.valid_from AS "validFrom",a.valid_until AS "validUntil" FROM community.assignments a JOIN community.roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id AND r.context_id=a.context_id AND r.status='active' WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.person_id=$3`,[...scope,row.person_id])).rows;
 const policies=(await client.query(`SELECT tenant_id AS "tenantId",context_id AS "contextId",role_id AS "roleId",person_id AS "personId",location_id AS "resourceId",binding_location_id AS "bindingSpaceId",action,effect,status,valid_from AS "validFrom",valid_until AS "validUntil" FROM community.policies WHERE tenant_id=$1 AND context_id=$2 AND location_id=$3 AND action='reserve'`,[...scope,row.location_id])).rows;
 const decision={tenantId:session.tenantId,contextId:session.contextId,person:{id:row.person_id,tenantId:session.tenantId,contextId:session.contextId,status:row.person_status,actionsConfigured:row.actions_configured},resource:{id:row.location_id,tenantId:session.tenantId,contextId:session.contextId,status:row.location_status},action:'reserve',bindings,policies};
 if(!communityDecision({...decision,at:now}).allowed||!communityDecisionForWindow(decision,row.starts_at,row.ends_at).allowed)fail('RESERVATION_NOT_AUTHORIZED','A pessoa não tem mais permissão para esse período.',409);
 await client.query(`UPDATE community.reservations SET status='confirmed' WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND status='pending'`,[id,...scope]);
 return {id,status:'confirmed',accessStatus:'not_requested'};
}
