import {createCommunitySpace,configureCommunitySpace} from '../../../modules/condo-management/community-manager.mjs';
export function personProfileHandler({withTenant,readJson,send,fail,idempotent,randomUUID,audit,sameOrigin,requireCapability,hashPassword}){
 return async function(req,res,url,session,cid){
  if(url.pathname==='/v1/auth/person-first-access'){
   if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   sameOrigin(req);
   if(session.role!=='end_user'||!session.user.passwordChangeSuggested)fail(409,'PERSON_FIRST_ACCESS_NOT_PENDING','O primeiro acesso já foi concluído.');
   const input=await readJson(req);let credential=null;
   if(input.action==='change'){
    if(input.password!==input.confirmation)fail(400,'PASSWORD_CONFIRMATION_MISMATCH','As senhas não coincidem.');
    credential=await hashPassword(input.password);
   }else if(input.action!=='keep')fail(400,'VALIDATION_ERROR','Escolha alterar ou manter sua senha.');
   await withTenant(session,c=>c.query('SELECT core.person_first_access($1,$2,$3,$4::jsonb,$5)',[session.sessionId,credential?.salt??null,credential?.hash??null,credential?JSON.stringify(credential.params):null,cid]));
   send(res,200,{user:{...session.user,passwordChangeSuggested:false}},cid);return true;
  }
  const match=url.pathname.match(/^\/v1\/people\/access-spaces(?:\/([0-9a-f-]{36}))?$/i);
  if(!match)return false;
  requireCapability(session,'spaces.read');
  if(req.method==='GET'&&!match[1]){
   const rows=await withTenant(session,c=>c.query(`SELECT s.id,s.name,coalesce(r.status,s.status) AS status,coalesce(l.kind,'other') AS kind,l.parent_id,l.capacity FROM ops.spaces s LEFT JOIN community.locations l ON l.id=s.id AND l.tenant_id=s.tenant_id AND l.context_id=s.context_id LEFT JOIN cowork.rooms r ON r.id=s.id AND r.tenant_id=s.tenant_id AND r.context_id=s.context_id WHERE s.tenant_id=$1 AND s.context_id=$2
    UNION ALL SELECT r.id,r.name,r.status,'room',NULL::uuid,NULL::integer FROM cowork.rooms r WHERE r.tenant_id=$1 AND r.context_id=$2 AND NOT EXISTS(SELECT 1 FROM ops.spaces s WHERE s.id=r.id) ORDER BY name,id`,[session.tenantId,session.contextId]));
   send(res,200,{items:rows.rows},cid);return true;
  }
  requireCapability(session,'spaces.write');sameOrigin(req);
  if(!['owner','admin'].includes(session.role)||session.user.contextKind!=='organization')fail(403,'PERSON_PROFILE_DENIED','Somente o gestor pode configurar espaços.');
  if(!((req.method==='POST'&&!match[1])||(req.method==='PATCH'&&match[1])))fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  const input=await readJson(req),id=match[1]||randomUUID();
  const outcome=await withTenant(session,c=>idempotent(c,req,session,'people.space.'+(match[1]?'configure':'create'),{id:match[1]||null,input},async()=>{
   await c.query(`INSERT INTO ops.spaces(id,tenant_id,context_id,name,status) SELECT id,tenant_id,context_id,name,'active' FROM cowork.rooms WHERE tenant_id=$1 AND context_id=$2 AND id=ANY($3::uuid[]) AND status='active' ON CONFLICT(id) DO NOTHING`,[session.tenantId,session.contextId,[match[1],input.parentId].filter(Boolean)]);
   await c.query(`INSERT INTO community.locations(id,tenant_id,context_id,kind) SELECT r.id,r.tenant_id,r.context_id,'room' FROM cowork.rooms r JOIN ops.spaces s ON s.id=r.id AND s.tenant_id=r.tenant_id AND s.context_id=r.context_id WHERE r.tenant_id=$1 AND r.context_id=$2 AND r.id=ANY($3::uuid[]) AND r.status='active' ON CONFLICT(id) DO NOTHING`,[session.tenantId,session.contextId,[match[1],input.parentId].filter(Boolean)]);
   await c.query('SELECT community.attach_existing_spaces()');
   const item=await (match[1]?configureCommunitySpace:createCommunitySpace)(c,session,input,id);
   await audit(c,session,'people.space.configured','Space',id,cid,{});
   return {status:match[1]?200:201,body:item};
  }));
  send(res,outcome.status,outcome.body,cid);return true;
 };
}
