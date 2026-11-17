import {communityDecision} from './community-policy.mjs';

const pointIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const deny=(code='OPENING_DENIED',message='Abertura não autorizada.',status=403)=>{throw Object.assign(new Error(message),{code,status});};

// Every read is scoped by the authenticated session. The browser supplies only
// the point id, never the person, camera, controller or authorization decision.
export async function authorizedOpeningPoint(client,session,id){
 if(session?.role!=='end_user'||!pointIdPattern.test(id||''))deny();
 const own=(await client.query('SELECT core.portal_self() AS data')).rows[0]?.data;
 const personId=own?.person?.id;
 if(!pointIdPattern.test(personId||''))deny();
 const row=(await client.query(`SELECT p.id,p.name,p.status,p.opening_enabled,p.door_number,p.mip_device_address,p.device_id,p.camera_device_id,
  d.kind AS controller_kind,d.profile_id,d.integration_protocol,d.ip_address,d.api_scheme,d.api_port,
  cam.kind AS camera_kind,cam.name AS camera_name,cam.status AS camera_status
  FROM community.access_points p
  LEFT JOIN ops.devices d ON d.id=p.device_id AND d.tenant_id=p.tenant_id AND d.context_id=p.context_id
  LEFT JOIN ops.devices cam ON cam.id=p.camera_device_id AND cam.tenant_id=p.tenant_id AND cam.context_id=p.context_id
  WHERE p.id=$1 AND p.tenant_id=$2 AND p.context_id=$3`,[id,session.tenantId,session.contextId])).rows[0];
 if(!row||row.status!=='active'||!row.opening_enabled||!row.device_id||!row.camera_device_id||!['camera','nvr'].includes(row.camera_kind))deny();
 const person=(await client.query('SELECT id,tenant_id AS "tenantId",context_id AS "contextId",status FROM ops.people WHERE id=$1 AND tenant_id=$2 AND context_id=$3',[personId,session.tenantId,session.contextId])).rows[0];
 const bindings=(await client.query(`SELECT tenant_id AS "tenantId",context_id AS "contextId",person_id AS "personId",role_id AS "roleId",location_id AS "spaceId",status,valid_from AS "validFrom",valid_until AS "validUntil" FROM community.assignments WHERE tenant_id=$1 AND context_id=$2 AND person_id=$3`,[session.tenantId,session.contextId,personId])).rows;
 const grant=(await client.query('SELECT enabled FROM community.person_opening_permissions WHERE tenant_id=$1 AND context_id=$2 AND person_id=$3 AND access_point_id=$4',[session.tenantId,session.contextId,personId,id])).rows[0];
 if(grant?.enabled!==true)deny();
 const policies=(await client.query(`SELECT tenant_id AS "tenantId",context_id AS "contextId",role_id AS "roleId",person_id AS "personId",access_point_id AS "resourceId",binding_location_id AS "bindingSpaceId",action,effect,status,valid_from AS "validFrom",valid_until AS "validUntil" FROM community.policies WHERE tenant_id=$1 AND context_id=$2 AND access_point_id=$3 AND action='remote_open'`,[session.tenantId,session.contextId,id])).rows;
 // Individual grants authorize an active binding, while explicit role denies
 // still win. An inactive/expired binding can never open a door.
 const grantPolicies=bindings.map(binding=>({tenantId:session.tenantId,contextId:session.contextId,roleId:binding.roleId,resourceId:id,bindingSpaceId:binding.spaceId,action:'remote_open',effect:'allow',status:'active',validFrom:null,validUntil:null}));
 const result=communityDecision({tenantId:session.tenantId,contextId:session.contextId,person:{id:personId,tenantId:session.tenantId,contextId:session.contextId,status:person?.status},resource:{id,tenantId:session.tenantId,contextId:session.contextId,status:row.status},action:'remote_open',bindings,policies:[...policies,...grantPolicies],at:new Date().toISOString()});
 if(!result.allowed)deny(result.reason==='explicit_deny'?'OPENING_EXPLICITLY_DENIED':'OPENING_DENIED');
 return {...row,personId};
}

export async function listAuthorizedOpeningPoints(client,session){
 if(session?.role!=='end_user')deny();
 const rows=(await client.query(`SELECT id FROM community.access_points WHERE tenant_id=$1 AND context_id=$2 AND opening_enabled=true AND status='active' ORDER BY name,id LIMIT 100`,[session.tenantId,session.contextId])).rows;
 const items=[];
 for(const row of rows){try{const point=await authorizedOpeningPoint(client,session,row.id);items.push({id:point.id,name:point.name,cameraName:point.camera_name});}catch(error){if(!['OPENING_DENIED','OPENING_EXPLICITLY_DENIED'].includes(error?.code))throw error;}}
 return items;
}

export function hikvisionOpenAccepted(httpStatus,body){
 if(httpStatus!==200&&httpStatus!==201)return false;
 if(typeof body!=='string'||body.length>8192)return false;
 return /<statusCode>\s*1\s*<\/statusCode>/i.test(body)&&/<(?:subStatusCode|statusString)>\s*(?:ok|OK)\s*<\/(?:subStatusCode|statusString)>/i.test(body);
}
