import {createHash,randomBytes,randomUUID} from 'node:crypto';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Creating a desk records intent only. It must remain disabled until the PBX
// confirms provisioning; the target user's membership is checked server-side.
export async function registerDesk({session,targetUserId,name,repository,hasModule}){
 if(!session||!uuid.test(session.tenantId||'')||!uuid.test(session.contextId||'')||!uuid.test(session.userId||'')||!['owner','admin'].includes(session.role))throw Error('DESK_FORBIDDEN');
 if(!uuid.test(targetUserId||'')||typeof name!=='string'||name.trim().length<2||name.trim().length>120)throw Error('INVALID_DESK');
 if(!await hasModule(session))throw Error('DESK_MODULE_UNAVAILABLE');
 if(!await repository.isEligibleUser(session,targetUserId))throw Error('DESK_USER_NOT_ELIGIBLE');
 const scope=session.contextId.toLowerCase()+'|'+targetUserId.toLowerCase();
 const endpoint='nv-d-'+createHash('sha256').update(scope).digest('hex').slice(0,32);
 const desk={id:randomUUID(),tenantId:session.tenantId,contextId:session.contextId,userId:targetUserId,approvedBy:session.userId,name:name.trim(),endpoint,password:randomBytes(32).toString('base64url'),enabled:false};
 // insertPending must enforce uniqueness and persist the secret outside logs.
 const stored=await repository.insertPending(session,desk);
 return {id:stored.id,name:stored.name,endpoint:stored.endpoint,status:'pending'};
}
