import {communityDecision,communityDecisionForWindow,communityInstant} from './community-policy.mjs';
import {createHmac} from 'node:crypto';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reject=()=>{throw Object.assign(new Error('Convite indisponível, expirado ou já utilizado.'),{code:'INVITATION_INVALID',status:403});};

// Scope must come from core.visit_invitation_scope(tokenHash), not from the
// visitor. The caller owns a transaction and enforces rate limits. This only
// registers the person and consumes the link; it does not enable a credential.
export async function registerCommunityVisitor(client,scope,tokenHash,input,{personId,now,idempotencyKey}){
 if(!scope||![scope.tenantId,scope.contextId,scope.visitId,personId].every(v=>typeof v==='string'&&uuid.test(v))||typeof tokenHash!=='string'||!/^[a-f0-9]{64}$/.test(tokenHash))reject();
 const at=communityInstant(now),name=typeof input?.name==='string'?input.name.trim():'';
 const contact=typeof input?.contact==='string'?input.contact.trim():'';
 if(at===null||!name||name.length>120||(input?.contact!=null&&typeof input.contact!=='string')||contact.length>80||typeof idempotencyKey!=='string'||!/^[A-Za-z0-9._:-]{12,128}$/.test(idempotencyKey))throw Object.assign(new Error('Confira os dados do visitante.'),{code:'VALIDATION_ERROR',status:400});
 const requestHash=createHmac('sha256',Buffer.from(tokenHash,'hex')).update(JSON.stringify(['visit-registration.v1',idempotencyKey,name,contact])).digest('hex');
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,740162))',[scope.contextId]);
 const v=(await client.query(`SELECT v.id,v.location_id,v.responsible_person_id,v.starts_at,v.ends_at,v.token_expires_at,v.token_consumed_at,v.registration_request_hash,v.status,p.status AS responsible_status,p.actions_configured,s.status AS location_status FROM community.visits v JOIN ops.people p ON p.id=v.responsible_person_id AND p.tenant_id=v.tenant_id AND p.context_id=v.context_id JOIN ops.spaces s ON s.id=v.location_id AND s.tenant_id=v.tenant_id AND s.context_id=v.context_id WHERE v.id=$1 AND v.tenant_id=$2 AND v.context_id=$3 AND v.token_hash=$4 FOR UPDATE OF v`,[scope.visitId,scope.tenantId,scope.contextId,tokenHash])).rows[0];
 if(!v||communityInstant(v.token_expires_at)===null||at>=communityInstant(v.token_expires_at)||communityInstant(v.ends_at)===null||at>=communityInstant(v.ends_at))reject();
 if(v.status==='registered'&&v.token_consumed_at!==null&&v.registration_request_hash===requestHash)return {id:scope.visitId,status:'registered',accessStatus:'not_requested',replayed:true};
 if(v.status!=='invited'||v.token_consumed_at!==null)reject();
 const params=[scope.tenantId,scope.contextId,v.responsible_person_id];
 const bindings=(await client.query(`SELECT a.tenant_id AS "tenantId",a.context_id AS "contextId",a.person_id AS "personId",a.role_id AS "roleId",a.location_id AS "spaceId",a.can_invite AS "canInvite",a.status,a.valid_from AS "validFrom",a.valid_until AS "validUntil" FROM community.assignments a JOIN community.roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id AND r.context_id=a.context_id AND r.status='active' WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.person_id=$3`,params)).rows;
 const policies=(await client.query(`SELECT tenant_id AS "tenantId",context_id AS "contextId",role_id AS "roleId",person_id AS "personId",location_id AS "resourceId",binding_location_id AS "bindingSpaceId",action,effect,status,valid_from AS "validFrom",valid_until AS "validUntil" FROM community.policies WHERE tenant_id=$1 AND context_id=$2 AND location_id=$3 AND action='invite'`,[scope.tenantId,scope.contextId,v.location_id])).rows;
 const decision={tenantId:scope.tenantId,contextId:scope.contextId,person:{id:v.responsible_person_id,tenantId:scope.tenantId,contextId:scope.contextId,status:v.responsible_status,actionsConfigured:v.actions_configured},resource:{id:v.location_id,tenantId:scope.tenantId,contextId:scope.contextId,status:v.location_status},action:'invite',relatedSpaceId:v.location_id,bindings,policies};
 if(!communityDecision({...decision,at:now}).allowed||!communityDecisionForWindow(decision,v.starts_at,v.ends_at).allowed)reject();
 await client.query(`INSERT INTO ops.people(id,tenant_id,context_id,name,contact,status,person_kind,valid_from,valid_until) VALUES($1,$2,$3,$4,$5,'active','visitor',$6,$7)`,[personId,scope.tenantId,scope.contextId,name,contact||null,v.starts_at,v.ends_at]);
 await client.query(`UPDATE community.visits SET visitor_person_id=$1,visitor_name=$2,token_consumed_at=$3,registration_request_hash=$4,status='registered' WHERE id=$5 AND tenant_id=$6 AND context_id=$7 AND status='invited'`,[personId,name,new Date(at).toISOString(),requestHash,scope.visitId,scope.tenantId,scope.contextId]);
 return {id:scope.visitId,status:'registered',accessStatus:'not_requested',replayed:false};
}
