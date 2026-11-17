// Resident/client portal adapter; preserves the existing condo.residents module identity.
// Account invitations grant portal membership only; never physical access.
export const portalRoutes=new Set(['GET /v1/portal/me','GET /v1/portal/charges','GET /v1/auth/me','GET /v1/auth/contexts','POST /v1/auth/context','POST /v1/auth/logout','POST /v1/auth/initial-password','POST /v1/auth/person-first-access','GET /v1/account','PATCH /v1/account','GET /v1/settings','GET /v1/ui/modules']);
export function allowsPortalRequest(method,path){return portalRoutes.has(`${method} ${path}`);}
export function portalHandler(d){
 const {query,withTenant,send,fail,readJson,token,tokenHash,hashPassword,verifyPassword,sameOrigin,rateLimit,clientIp}=d;
 function mapped(error){
  if(error.code==='23505')fail(409,'PORTAL_ALREADY_LINKED','Esta pessoa ou conta já possui vínculo neste espaço.');
  if(['42501','22023'].includes(error.code))fail(403,'PORTAL_DENIED','Convite ou vínculo indisponível. Confira os dados com o gestor.');
  throw error;
 }
 return {
  async public(req,res,url,cid){
   if(url.pathname!=='/v1/portal/activate'||req.method!=='POST')return false;
   sameOrigin(req);rateLimit(`portal-activate:${clientIp(req)}`,5,15*60*1000);
   const b=await readJson(req);
   if(typeof b.token!=='string'||!/^[A-Za-z0-9_-]{64}$/.test(b.token)||typeof b.password!=='string'||b.password.length>128)fail(400,'INVITATION_INVALID','Confira o convite e a senha.');
   const hash=tokenHash(b.token);
   const email=(await query('SELECT core.portal_invitation_email($1) AS email',[hash])).rows[0]?.email;
   if(!email)fail(403,'INVITATION_INVALID','Convite inválido, expirado ou já utilizado. Peça um novo ao gestor.');
   const user=(await query('SELECT * FROM core.get_login_user($1)',[email])).rows[0];
   let credential=null;
   if(user){if(!(await verifyPassword(b.password,user.password_salt,user.password_hash,user.password_params)))fail(403,'ACCOUNT_VERIFICATION_REQUIRED','Se já tem uma conta, informe a senha atual. Caso contrário, confira a senha e o convite.');}
   else {if(b.password!==b.confirmation)fail(400,'PASSWORD_CONFIRMATION','Confirme a mesma senha.');credential=await hashPassword(b.password);}
   try{await query('SELECT core.accept_portal_invitation($1,$2,$3,$4,$5,$6,$7)',[hash,user?.user_id||null,user?.password_hash||null,credential?.salt||null,credential?.hash||null,credential?JSON.stringify(credential.params):null,cid]);}catch(error){mapped(error);}
   send(res,200,{activated:true},cid);return true;
  },
  async private(req,res,url,s,cid){
   if(url.pathname==='/v1/portal/charges'&&req.method==='GET'){
    if(s.role!=='end_user')fail(403,'PORTAL_ONLY','Disponível para moradores e clientes.');
    const items=await withTenant(s,async c=>{
     const person=(await c.query('SELECT core.portal_self() AS data')).rows[0]?.data?.person;
     if(!person?.id)fail(403,'PORTAL_DENIED','Vínculo indisponível.');
     return (await c.query(`SELECT id,description,amount,due_date AS "dueDate",status,billing_type AS "billingType",invoice_url AS "invoiceUrl" FROM finance.charges WHERE tenant_id=$1 AND context_id=$2 AND source_kind='person' AND source_id=$3 AND provider_id IS NOT NULL ORDER BY due_date DESC LIMIT 100`,[s.tenantId,s.contextId,person.id])).rows;
    });
    send(res,200,{items},cid);return true;
   }
   if(url.pathname==='/v1/portal/me'&&req.method==='GET'){
    if(s.role!=='end_user')fail(403,'PORTAL_ONLY','Disponível para moradores e clientes.');
    try{const data=await withTenant(s,async c=>{
     const result=(await c.query('SELECT core.portal_self() AS data')).rows[0].data;
     const site=(await c.query('SELECT config FROM cowork.sites WHERE context_id=$1',[s.contextId])).rows[0];
     const config=site?.config;
     const photo=config?.gallery?.[0]||config?.types?.find(type=>type.photos?.length)?.photos?.[0];
     // Only same-origin uploaded media may become a private portal background.
     if(typeof photo==='string'&&/^\/api\/v1\/public\/cowork-media\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(photo))result.heroImage=photo;
     return result;
    });send(res,200,data,cid);}catch(error){mapped(error);}return true;
   }
   const match=url.pathname.match(/^\/v1\/people\/([0-9a-f-]{36})\/portal-invitation$/);
   if(!match||req.method!=='POST')return false;
   if(!['owner','admin'].includes(s.role)||s.user.contextKind!=='organization')fail(403,'INVITATION_DENIED','Somente o gestor do espaço pode convidar.');
   sameOrigin(req);rateLimit(`portal-issue:${s.userId}`,20,60*1000);
   const secret=token(48);
   try{const data=await withTenant(s,async c=>(await c.query('SELECT core.issue_portal_invitation($1,$2,$3) AS data',[match[1],tokenHash(secret),cid])).rows[0].data);
    send(res,201,{...data,activationPath:`/portal/ativar#convite=${secret}`},cid);
   }catch(error){mapped(error);}return true;
  }
 };
}
