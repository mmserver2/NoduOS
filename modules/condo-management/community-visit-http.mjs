import {visitTokenHash} from './community-invite-token.mjs';
import {registerCommunityVisitor} from './community-visit-registration.mjs';

// Public route is staged only; resolve scope from the opaque token and never
// accept a tenant/context from the browser. External activation is rate limited.
export function communityVisitPublicHandler({query,withTenant,readJson,send,fail,sameOrigin,rateLimit,clientIp,randomUUID,auditPublicVisit,requirePublicInviteEntitlement,clock=()=>new Date().toISOString()}){
 if(typeof auditPublicVisit!=='function'||typeof requirePublicInviteEntitlement!=='function')throw new Error('Public invitation security dependencies are required');
 return async function handle(req,res,url,correlationId){
  if(url.pathname!=='/v1/community/visit/register'||req.method!=='POST')return false;
  sameOrigin(req);rateLimit(`visit-register:${clientIp(req)}`,10,15*60*1000);
  const input=await readJson(req);let hash;
  try{hash=visitTokenHash(input.token);}catch{fail(403,'INVITATION_INVALID','Convite indisponível, expirado ou já utilizado.');}
  const scope=(await query('SELECT core.visit_invitation_scope($1) AS scope',[hash])).rows[0]?.scope;
  if(!scope)fail(403,'INVITATION_INVALID','Convite indisponível, expirado ou já utilizado.');
  const result=await withTenant({...scope,userId:''},async c=>{
   await requirePublicInviteEntitlement(c,scope,hash);
   const outcome=await registerCommunityVisitor(c,scope,hash,{name:input.name,contact:input.contact},{personId:randomUUID(),now:clock(),idempotencyKey:req.headers['idempotency-key']});
   if(!outcome.replayed)await auditPublicVisit(c,scope,outcome.id,correlationId);
   return outcome;
  });
  send(res,200,{id:result.id,status:result.status,accessStatus:result.accessStatus},correlationId,result.replayed?{'idempotency-replayed':'true'}:{});return true;
 };
}
