import {mapHierarchyError} from './hierarchy.mjs';
import {randomUUID} from 'node:crypto';
export function retirementHandler({query,withTenant,readJson,send,fail,sameOrigin,safeIdempotencyKey,syncPersonAccess,removeDevice,removeTunnel,routerCleanup,stopContextMedia}){
 async function operate(session,id,body,correlationId){
  const outcome=await withTenant(session,async guard=>{
   // The lock covers external I/O too. Another request cannot advance this job.
   const lock=await guard.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,350123)) AS locked',[id]);
   if(!lock.rows[0].locked)fail(409,'RETIREMENT_BUSY','O encerramento já está em andamento. Aguarde e atualize.');
   const scope=async(begin=false)=>(await guard.query('SELECT core.child_retirement_scope($1,$2,$3,$4) AS result',[id,begin,body.confirmation??null,correlationId])).rows[0].result;
   let info=await scope(body.action==='begin');
   const child={...session,tenantId:info.tenantId,contextId:info.contextId,role:'owner',user:{...session.user,contextKind:'organization'}};
   let blocked=false,message=null;
   if(body.action==='advance'){
    if(!info.stage)fail(409,'RETIREMENT_NOT_STARTED','Confira o plano e confirme o nome antes de iniciar.');
    if(info.stage==='revoking'){
     const access=await withTenant(child,async c=>(await c.query("SELECT person_id,device_id FROM ops.person_device_access WHERE tenant_id=$1 AND context_id=$2 AND (desired_enabled OR sync_status<>'removed') ORDER BY id LIMIT 1",[child.tenantId,id])).rows[0]);
     if(access){
      await syncPersonAccess(child,access.person_id,access.device_id);
      const pending=await withTenant(child,c=>c.query("SELECT 1 FROM ops.person_device_access WHERE person_id=$1 AND device_id=$2 AND tenant_id=$3 AND context_id=$4 AND (desired_enabled OR sync_status<>'removed')",[access.person_id,access.device_id,child.tenantId,id]));
      blocked=Boolean(pending.rowCount);if(blocked)message='Revogação pendente no facial. Restabeleça a comunicação e continue; o equipamento e as credenciais foram preservados.';
     }
     info=await scope();
     if(!info.counts.pendingFacials){
      if(info.counts.pendingExternal){blocked=true;message='Há permissões de outra integração aguardando confirmação de revogação. Os dispositivos e a conexão foram preservados.';}
      else await guard.query('SELECT core.advance_child_retirement($1,$2,$3)',[id,'devices',correlationId]);
     }
    }else if(info.stage==='devices'){
     const device=await withTenant(child,async c=>(await c.query('SELECT id FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 ORDER BY id LIMIT 1',[child.tenantId,id])).rows[0]);
     if(device)await removeDevice(child,device.id,correlationId);
     info=await scope();if(!info.counts.devices)await guard.query('SELECT core.advance_child_retirement($1,$2,$3)',[id,'network',correlationId]);
    }else if(info.stage==='network'){
     const tunnel=await withTenant(child,async c=>(await c.query('SELECT id FROM ops.network_tunnels WHERE tenant_id=$1 AND context_id=$2 ORDER BY id LIMIT 1',[child.tenantId,id])).rows[0]);
     if(tunnel)await removeTunnel(child,tunnel.id,correlationId);
     info=await scope();if(!info.counts.tunnels)await guard.query('SELECT core.advance_child_retirement($1,$2,$3)',[id,'completed',correlationId]);
    }
    info=await scope();
   }
   if(body.action==='advance'&&info.stage!=='completed')await guard.query('SELECT core.defer_child_retirement($1,$2)',[id,blocked?60:1]);
   const {networkSnapshot,...publicInfo}=info;
   return {...publicInfo,blocked,message,mediaSync:'asynchronous',routerCleanup:info.stage==='completed'?networkSnapshot.map(t=>({tunnelId:t.id,script:routerCleanup(t)})):[]};
  }).catch(error=>{
   if(error.code==='22023')fail(400,'CONFIRMATION_REQUIRED','Digite o nome exato do cliente para iniciar.');
   if(error.code==='23514')fail(409,'RETIREMENT_PENDING','Ainda existem dependências para concluir esta etapa.');
   throw mapHierarchyError(error);
  });
  if(body.action==='begin')stopContextMedia(outcome.contextId);
  return outcome;
 }
 const handler=async(req,res,url,session,correlationId)=>{
  const match=url.pathname.match(/^\/v1\/hierarchy\/([0-9a-f-]{36})\/retirement$/i);if(!match)return false;
  if(!['GET','POST'].includes(req.method))fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  const body=req.method==='POST'?await readJson(req):{};
  if(req.method==='POST'){
   sameOrigin(req);if(!safeIdempotencyKey(req.headers['idempotency-key']))fail(400,'IDEMPOTENCY_KEY_REQUIRED','Identifique a operação.');
   if(!['begin','advance'].includes(body.action))fail(400,'VALIDATION_ERROR','Etapa inválida.');
  }
  send(res,200,await operate(session,match[1],body,correlationId),correlationId);return true;
 };
 handler.processPending=async()=>{
  const job=(await query('SELECT * FROM core.pending_child_retirements()')).rows[0];if(!job)return;
  const parent={tenantId:job.tenant_id,contextId:job.parent_id,userId:job.created_by,user:{id:job.created_by},role:'owner'};
  try{await operate(parent,job.context_id,{action:'advance'},randomUUID());}
  catch(error){if(error.code==='RETIREMENT_BUSY')return;await withTenant(parent,c=>c.query('SELECT core.defer_child_retirement($1,$2)',[job.context_id,60]));throw error;}
 };
 return handler;
}
