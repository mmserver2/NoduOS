import {registerDesk} from './desk-registration.mjs';

export function deskHandler({withTenant,readJson,sameOrigin,send,store,hasModule,requireCapability=()=>{},audit=async()=>{}}){
 return async function handle(req,res,url,session,correlationId){
  if(!['/v1/voip/desks','/v1/voip/desk-candidates'].includes(url.pathname))return false;
  if(!session||!['owner','admin'].includes(session.role)){
   send(res,403,{error:{code:'DESK_FORBIDDEN',message:'Acesso não autorizado.'}},correlationId);return true;
  }
  requireCapability(session,req.method==='POST'?'condo.voip.write':'condo.voip.read');
  if(!await hasModule(session)){
   send(res,403,{error:{code:'DESK_MODULE_UNAVAILABLE',message:'Interfonia indisponível neste ambiente.'}},correlationId);return true;
  }
  if(url.pathname==='/v1/voip/desk-candidates'){
   if(req.method!=='GET'){
    send(res,405,{error:{code:'METHOD_NOT_ALLOWED',message:'Método não permitido.'}},correlationId);return true;
   }
   const users=await withTenant(session,async c=>(await c.query('SELECT user_id,user_name FROM voip.desk_candidates()')).rows);
   send(res,200,{users:users.map(row=>({id:row.user_id,name:row.user_name}))},correlationId);return true;
  }
  if(req.method==='GET'){
   const rows=(await store.list()).filter(d=>d.tenantId===session.tenantId&&d.contextId===session.contextId);
   send(res,200,{desks:rows.map(d=>({id:d.id||null,name:d.name||'Portaria',userId:d.userId,endpoint:d.endpoint,status:d.enabled?'active':'pending'}))},correlationId);return true;
  }
  if(req.method!=='POST'){
   send(res,405,{error:{code:'METHOD_NOT_ALLOWED',message:'Método não permitido.'}},correlationId);return true;
  }
  sameOrigin(req);const body=await readJson(req);
  const repository={
   isEligibleUser:async(s,userId)=>withTenant(s,async c=>(await c.query('SELECT voip.desk_user_is_eligible($1) AS eligible',[userId])).rows[0]?.eligible===true),
   insertPending:async(s,desk)=>{
    // Record an attempt before the nontransactional secret store write. A
    // later write failure must not be recorded as a successful registration.
    await withTenant(s,c=>audit(c,s,'nodevoice.desk.registration_requested','VoipDesk',desk.endpoint,correlationId,{targetUserId:desk.userId}));
    const stored=await store.insert(desk);
    await withTenant(s,c=>audit(c,s,'nodevoice.desk.registration_created','VoipDesk',desk.endpoint,correlationId,{targetUserId:desk.userId}));
    return stored;
   }
  };
  let desk;
  try{desk=await registerDesk({session,targetUserId:body?.userId,name:body?.name,repository,hasModule})}
  catch(error){
   const errors={INVALID_DESK:[400,'Confira o nome e o usuário escolhido.'],DESK_USER_NOT_ELIGIBLE:[400,'O usuário não possui vínculo ativo com este ambiente.'],DESK_CONFLICT:[409,'Esta pessoa já possui uma portaria neste ambiente.'],DESK_FORBIDDEN:[403,'Acesso não autorizado.'],DESK_MODULE_UNAVAILABLE:[403,'Interfonia indisponível neste ambiente.']};
   const mapped=errors[error.message];if(!mapped)throw error;
   send(res,mapped[0],{error:{code:error.message,message:mapped[1]}},correlationId);return true;
  }
  send(res,201,{desk},correlationId);return true;
 };
}
