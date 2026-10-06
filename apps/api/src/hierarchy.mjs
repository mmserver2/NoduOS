import {randomUUID} from 'node:crypto';
export function validateProvision(input,allowedModules){
 const name=typeof input.name==='string'?input.name.trim():'';
 if(name.length<2||name.length>120)throw Object.assign(new Error('Nome deve ter entre 2 e 120 caracteres'),{status:400,code:'VALIDATION_ERROR'});
 if(input.primaryColor!==null&&input.primaryColor!==undefined&&!/^#[0-9a-f]{6}$/i.test(input.primaryColor))throw Object.assign(new Error('Cor inválida'),{status:400,code:'VALIDATION_ERROR'});
 if(!Array.isArray(input.modules)||input.modules.length>allowedModules.length||input.modules.some(id=>!allowedModules.includes(id))||new Set(input.modules).size!==input.modules.length)throw Object.assign(new Error('Lista de módulos inválida'),{status:400,code:'VALIDATION_ERROR'});
 if(input.organizationType!==null&&input.organizationType!==undefined&&!['condominium','coworking','school','business'].includes(input.organizationType))throw Object.assign(new Error('Tipo de cliente inválido'),{status:400,code:'VALIDATION_ERROR'});
 return {name,primaryColor:input.primaryColor??null,organizationType:input.organizationType??null,modules:input.modules};
}
export function mapHierarchyError(error){
 if(error.code==='42501')return Object.assign(new Error('Acesso não autorizado a este contexto'),{status:403,code:'CONTEXT_DENIED'});
 if(error.code==='40001')return Object.assign(new Error('A configuração mudou. Recarregue antes de salvar.'),{status:409,code:'VERSION_CONFLICT'});
 if(error.code==='23514'||error.code==='23503')return Object.assign(new Error('Configuração de contexto inválida'),{status:400,code:'VALIDATION_ERROR'});
 return error;
}
export async function contextInfo(withTenant,scope){try{return await withTenant(scope,async client=>(await client.query('SELECT core.current_context_info() AS info')).rows[0].info);}catch(error){throw mapHierarchyError(error);}}
export function hierarchyHandler({withTenant,readJson,send,fail,idempotent,commercialModules}){
 return async(req,res,url,session,correlationId)=>{
  if(url.pathname!=='/v1/hierarchy')return false;
  try{
   if(req.method==='GET'){
    const result=await withTenant(session,async client=>(await client.query('SELECT core.context_children() AS data')).rows[0].data);
    send(res,200,result,correlationId);return true;
   }
   if(req.method==='POST'){
    const input=validateProvision(await readJson(req),commercialModules);
    const outcome=await withTenant(session,client=>idempotent(client,req,session,'core.context.provision',input,async()=>{
     const result=await client.query('SELECT core.provision_child($1,$2,$3,$4,$5,$6) AS data',[randomUUID(),input.name,input.organizationType,input.primaryColor,input.modules,correlationId]);
     return {status:201,body:result.rows[0].data};
    }));send(res,outcome.status,outcome.body,correlationId);return true;
   }
   fail(405,'METHOD_NOT_ALLOWED','Método não permitido');
  }catch(error){throw mapHierarchyError(error);}
 };
}
