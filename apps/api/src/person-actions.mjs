import {requireCommunityManager} from '../../../modules/condo-management/community-manager.mjs';
import {communityDecision} from '../../../modules/condo-management/community-policy.mjs';
const uuid=/^[0-9a-f-]{36}$/i;
export function personActionsHandler({withTenant,readJson,send,fail,idempotent,sameOrigin,requireCapability,requireCommunityEntitlement}){
 return async(req,res,url,session,cid)=>{
  const match=/^\/v1\/people\/([0-9a-f-]{36})\/permissions$/.exec(url.pathname);if(!match)return false;
  requireCommunityManager(session);requireCapability(session,req.method==='GET'?'people.read':'people.write');
  if(!['GET','PUT'].includes(req.method))fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  const features={reserve:false,invite:false};
  for(const action of Object.keys(features)){try{await requireCommunityEntitlement(session,'policy.'+action,req.method==='PUT');features[action]=true;}catch(error){if(error.code!=='MODULE_DISABLED')throw error;}}
  const personId=match[1];
  if(req.method==='PUT'){
   sameOrigin(req);const input=await readJson(req);
   if(!input||Object.keys(input).some(key=>!['reserve','invite'].includes(key))||!Object.keys(input).length)fail(400,'VALIDATION_ERROR','Confira as permissões.');
   for(const [action,ids] of Object.entries(input)){if(!features[action])fail(403,'MODULE_DISABLED','Este recurso não está habilitado.');if(!Array.isArray(ids)||ids.length>1000||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!uuid.test(id)))fail(400,'VALIDATION_ERROR','Escolha os espaços deste ambiente.');}
   try{
    const result=await withTenant(session,c=>idempotent(c,req,session,'person.permissions.replace',{personId,input},async()=>{await c.query('SELECT core.save_person_actions($1,$2::jsonb,$3)',[personId,JSON.stringify(input),cid]);return {status:200,body:{saved:true}};}));
    send(res,result.status,result.body,cid);return true;
   }catch(error){if(['23514','23503','22P02'].includes(error.code))fail(400,'PERSON_PERMISSIONS_INVALID','Salve o vínculo da pessoa e confira os espaços selecionados. Convites exigem vínculo com o destino.');throw error;}
  }
  const output=await withTenant(session,async c=>{
   const person=(await c.query('SELECT id,status,actions_configured FROM ops.people WHERE id=$1 AND tenant_id=$2 AND context_id=$3',[personId,session.tenantId,session.contextId])).rows[0];if(!person)fail(404,'NOT_FOUND','Pessoa indisponível.');
   const scope=[session.tenantId,session.contextId];
   const bindings=(await c.query(`SELECT a.tenant_id AS "tenantId",a.context_id AS "contextId",a.person_id AS "personId",a.role_id AS "roleId",a.location_id AS "spaceId",a.can_invite AS "canInvite",a.status,a.valid_from AS "validFrom",a.valid_until AS "validUntil" FROM community.assignments a JOIN community.roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id AND r.context_id=a.context_id AND r.status='active' WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.person_id=$3`,[...scope,personId])).rows;
   const policies=(await c.query(`SELECT tenant_id AS "tenantId",context_id AS "contextId",role_id AS "roleId",person_id AS "personId",location_id AS "resourceId",binding_location_id AS "bindingSpaceId",action,effect,status,valid_from AS "validFrom",valid_until AS "validUntil",managed_by_people FROM community.policies WHERE tenant_id=$1 AND context_id=$2 AND action IN ('reserve','invite')`,scope)).rows;
   const spaces=(await c.query(`SELECT s.id,s.name,s.status FROM ops.spaces s JOIN community.locations l ON l.id=s.id AND l.tenant_id=s.tenant_id AND l.context_id=s.context_id WHERE s.tenant_id=$1 AND s.context_id=$2 AND s.status='active' ORDER BY s.name`,scope)).rows;
   return {features,items:spaces.map(space=>{
    const base={tenantId:session.tenantId,contextId:session.contextId,person:{id:personId,tenantId:session.tenantId,contextId:session.contextId,status:person.status,actionsConfigured:person.actions_configured},resource:{id:space.id,tenantId:session.tenantId,contextId:session.contextId,status:space.status},bindings,policies,at:new Date().toISOString()};
    const explicit=action=>policies.find(p=>p.personId===personId&&p.resourceId===space.id&&p.action===action&&p.managed_by_people&&p.status==='active');
    // Show stored choices even for a future binding; actual use still validates time.
    return {id:space.id,name:space.name,bound:bindings.some(b=>b.spaceId===space.id&&b.status==='active'),reserve:explicit('reserve')?.effect==='allow'||(!explicit('reserve')&&communityDecision({...base,action:'reserve'}).allowed),invite:explicit('invite')?.effect==='allow'||(!explicit('invite')&&communityDecision({...base,action:'invite',relatedSpaceId:space.id}).allowed)};
   })};
  });send(res,200,output,cid);return true;
 };
}
