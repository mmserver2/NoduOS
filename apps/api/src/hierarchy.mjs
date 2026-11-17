import {randomUUID} from 'node:crypto';
import {validateInitialStructure,requireStructurePartner} from './partner-structure.mjs';
import {requireModuleSelection} from './module-registry.mjs';
export function validateProvision(input,allowedModules){
 const name=typeof input.name==='string'?input.name.trim():'';
 if(name.length<2||name.length>120)throw Object.assign(new Error('Nome deve ter entre 2 e 120 caracteres'),{status:400,code:'VALIDATION_ERROR'});
 if(input.primaryColor!==null&&input.primaryColor!==undefined&&!/^#[0-9a-f]{6}$/i.test(input.primaryColor))throw Object.assign(new Error('Cor primária inválida'),{status:400,code:'VALIDATION_ERROR'});
 if(input.secondaryColor!==null&&input.secondaryColor!==undefined&&!/^#[0-9a-f]{6}$/i.test(input.secondaryColor))throw Object.assign(new Error('Cor secundária inválida'),{status:400,code:'VALIDATION_ERROR'});
 if(input.logoUrl!==null&&input.logoUrl!==undefined&&(!/^https:\/\/[^\s]+$/i.test(input.logoUrl)||input.logoUrl.length>2048))throw Object.assign(new Error('Logo deve usar um endereço HTTPS válido'),{status:400,code:'VALIDATION_ERROR'});
 if(!Array.isArray(input.modules)||input.modules.length>allowedModules.length||input.modules.some(id=>!allowedModules.includes(id))||new Set(input.modules).size!==input.modules.length)throw Object.assign(new Error('Lista de módulos inválida'),{status:400,code:'VALIDATION_ERROR'});
 if(input.organizationType!==null&&input.organizationType!==undefined&&!['condominium','coworking','school','business','hospitality_flat'].includes(input.organizationType))throw Object.assign(new Error('Tipo de cliente inválido'),{status:400,code:'VALIDATION_ERROR'});
 if(input.organizationType==='hospitality_flat'&&!input.modules.includes('condo.hospitality'))throw Object.assign(new Error('Hotelaria / Flat exige o módulo de hotelaria'),{status:400,code:'MODULE_DEPENDENCY_REQUIRED'});
 const managerName=typeof input.managerName==='string'?input.managerName.trim():'';
 const managerEmail=typeof input.managerEmail==='string'?input.managerEmail.trim().toLowerCase():'';
 const managerTemporaryPassword=typeof input.managerTemporaryPassword==='string'?input.managerTemporaryPassword:'';
 const reuseManagerAccount=input.reuseManagerAccount===true;
 if(input.reuseManagerAccount!==undefined&&typeof input.reuseManagerAccount!=='boolean')throw Object.assign(new Error('Confira a opção de reutilização da conta.'),{status:400,code:'VALIDATION_ERROR'});
 if(managerName.length<2||managerName.length>120)throw Object.assign(new Error('Nome do gestor deve ter entre 2 e 120 caracteres'),{status:400,code:'VALIDATION_ERROR'});
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(managerEmail)||managerEmail.length>254)throw Object.assign(new Error('E-mail do gestor inválido'),{status:400,code:'VALIDATION_ERROR'});
 if(!reuseManagerAccount&&(managerTemporaryPassword.length<8||managerTemporaryPassword.length>128))throw Object.assign(new Error('A senha inicial deve ter de 8 a 128 caracteres'),{status:400,code:'VALIDATION_ERROR'});
 requireModuleSelection(input.modules);
 return {name,primaryColor:input.primaryColor??null,secondaryColor:input.secondaryColor??null,logoUrl:input.logoUrl??null,organizationType:input.organizationType??null,modules:input.modules,managerName,managerEmail,managerTemporaryPassword,reuseManagerAccount,initialStructure:validateInitialStructure(input.initialStructure)};
}
export function mapHierarchyError(error){
 if(error.code==='42501')return Object.assign(new Error('Acesso não autorizado a este contexto'),{status:403,code:'CONTEXT_DENIED'});
 if(error.code==='40001')return Object.assign(new Error('A configuração mudou. Recarregue antes de salvar.'),{status:409,code:'VERSION_CONFLICT'});
 if(error.code==='23505')return Object.assign(new Error('Este e-mail já possui uma conta. O vínculo de conta existente será disponibilizado na próxima etapa.'),{status:409,code:'MANAGER_ACCOUNT_EXISTS'});
 if(error.code==='23514'||error.code==='23503')return Object.assign(new Error('Configuração de contexto inválida'),{status:400,code:'VALIDATION_ERROR'});
 return error;
}
export async function contextInfo(withTenant,scope){try{return await withTenant(scope,async client=>(await client.query('SELECT core.current_context_info() AS info')).rows[0].info);}catch(error){throw mapHierarchyError(error);}}
export function hierarchyHandler({withTenant,readJson,send,fail,idempotent,commercialModules,hashPassword}){
 return async(req,res,url,session,correlationId)=>{
  const managers=url.pathname.match(/^\/v1\/hierarchy\/([0-9a-f-]{36})\/managers$/i);
  if(managers){
   try{
    if(req.method==='GET'){const items=await withTenant(session,async client=>(await client.query('SELECT core.partner_manager_list($1) AS data',[managers[1]])).rows[0].data);send(res,200,{items},correlationId);return true;}
    if(req.method!=='PATCH')fail(405,'METHOD_NOT_ALLOWED','Método não permitido');
    if(req.headers['x-noduos-csrf']!=='1')fail(403,'CSRF_REJECTED','Requisição de sessão rejeitada.');
    const body=await readJson(req),email=typeof body.email==='string'?body.email.trim().toLowerCase():'',expected=body.expectedEmail;
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.managerId||'')||typeof expected!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof body.sharedConfirmed!=='boolean')fail(400,'VALIDATION_ERROR','Confira a conta e o e-mail do gestor.');
    let password=null;
    if(body.newPassword){if(typeof body.newPassword!=='string'||body.newPassword.length<8||body.newPassword.length>128||!/^(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\s]).{8,128}$/.test(body.newPassword)||body.newPassword!==body.confirmation)fail(400,'VALIDATION_ERROR','Confira a senha e a confirmação.');password=await hashPassword(body.newPassword);}
    if(email===expected&&!password)fail(400,'VALIDATION_ERROR','Altere o e-mail ou informe uma nova senha.');
    const result=await withTenant(session,client=>idempotent(client,req,session,'partner.manager.credentials',{partnerId:managers[1],managerId:body.managerId,expectedEmail:expected,email,passwordReset:Boolean(password),sharedConfirmed:body.sharedConfirmed},async()=>{await client.query('SELECT core.partner_manager_update($1,$2,$3,$4,$5,$6,$7)',[managers[1],body.managerId,expected,email,password?JSON.stringify(password):null,body.sharedConfirmed,correlationId]);return {status:200,body:{updated:true}};}));
    send(res,result.status,result.body,correlationId);return true;
   }catch(error){throw mapHierarchyError(error);}
  }
  const target=url.pathname.match(/^\/v1\/hierarchy\/([0-9a-f-]{36})$/);
  if(url.pathname!=='/v1/hierarchy'&&!target)return false;
  try{
   if(target){
    if(!['PATCH','DELETE'].includes(req.method))fail(405,'METHOD_NOT_ALLOWED','Método não permitido');
    const body=await readJson(req);let input;let managerPassword=null;let managerEmail=null;let voipUpdate=null;
    if(req.method==='PATCH'&&body.voipEnabled!==undefined){if(req.headers['x-noduos-csrf']!=='1')fail(403,'CSRF_REJECTED','Requisição de sessão rejeitada.');if(typeof body.voipEnabled!=='boolean'||!Number.isSafeInteger(body.voipRevision)||body.voipRevision<0)fail(400,'VALIDATION_ERROR','Confira a concessão VoIP.');voipUpdate={enabled:body.voipEnabled,revision:body.voipRevision};}
    if(req.method==='PATCH'&&body.managerEmail!==undefined){managerEmail=String(body.managerEmail).trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(managerEmail)||managerEmail.length>254||typeof body.expectedManagerEmail!=='string')fail(400,'VALIDATION_ERROR','Confira o login do gestor.');if(body.managerNewPassword){if(typeof body.managerNewPassword!=='string'||body.managerNewPassword.length<8||body.managerNewPassword.length>128||body.managerNewPassword!==body.managerPasswordConfirmation)fail(400,'VALIDATION_ERROR','A senha temporária deve ter de 8 a 128 caracteres e confirmação igual.');managerPassword=await hashPassword(body.managerNewPassword);}}
    if(req.method==='PATCH'){
     if(typeof body.name!=='string'||body.name.trim().length<2||body.name.length>120||!Number.isSafeInteger(body.version))fail(400,'VALIDATION_ERROR','Confira o nome e recarregue o cadastro.');
     if(body.organizationType!=null&&!['condominium','coworking','school','business','hospitality_flat'].includes(body.organizationType))fail(400,'VALIDATION_ERROR','Tipo de espaço inválido.');
     for(const field of ['primaryColor','secondaryColor','tertiaryColor'])if(body[field]!=null&&!/^#[0-9a-f]{6}$/i.test(body[field]))fail(400,'VALIDATION_ERROR','Cor inválida.');
     if(body.logoUrl!=null&&(typeof body.logoUrl!=='string'||body.logoUrl.length>2048||!/^https:\/\/[^\s]+$/i.test(body.logoUrl)))fail(400,'VALIDATION_ERROR','Use um endereço HTTPS para o logo.');
     const contact={};for(const key of ['cnpj','phone','email','postalCode','street','number','complement','district','city','state']){const value=body.contact?.[key]??'';if(typeof value!=='string'||value.length>254)fail(400,'VALIDATION_ERROR','Contato ou endereço inválido.');contact[key]=value.trim();}
     if(contact.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email))fail(400,'VALIDATION_ERROR','E-mail de contato inválido.');
     input={name:body.name.trim(),version:body.version,organizationType:body.organizationType??null,primaryColor:body.primaryColor??null,secondaryColor:body.secondaryColor??null,tertiaryColor:body.tertiaryColor??null,logoUrl:body.logoUrl??null,contact};
    }else{if(typeof body.confirmation!=='string')fail(400,'VALIDATION_ERROR','Confirme o nome do ambiente.');input={confirmation:body.confirmation};}
    const outcome=await withTenant(session,client=>idempotent(client,req,session,'core.context.'+req.method,{id:target[1],...input,managerEmail,passwordReset:Boolean(managerPassword),...(voipUpdate?{voip:voipUpdate}:{})},async()=>{const result=await client.query('SELECT core.manage_child($1,$2,$3,$4) AS data',[target[1],req.method==='PATCH'?'edit':'delete',JSON.stringify(input),correlationId]);if(managerEmail!==null)await client.query('SELECT core.update_child_manager($1,$2,$3,$4,$5)',[target[1],body.expectedManagerEmail,managerEmail,managerPassword?JSON.stringify(managerPassword):null,correlationId]);if(voipUpdate)await client.query('SELECT voip.child_license($1,$2,$3,$4)',[target[1],voipUpdate.enabled,voipUpdate.revision,correlationId]);return {status:200,body:result.rows[0].data};}));
    send(res,outcome.status,outcome.body,correlationId);return true;
   }
   if(req.method==='GET'){
    const result=await withTenant(session,async client=>(await client.query('SELECT core.context_children() AS data')).rows[0].data);
    send(res,200,result,correlationId);return true;
   }
   if(req.method==='POST'){
    const input=validateProvision(await readJson(req),commercialModules);
    if(session.user?.contextKind==='partner'&&!input.initialStructure)fail(400,'STRUCTURE_REQUIRED','Defina a estrutura inicial do cliente.');
    if(input.initialStructure)requireStructurePartner(session);
    const password=input.reuseManagerAccount?null:await hashPassword(input.managerTemporaryPassword);
    const {managerTemporaryPassword,...command}=input;
    const outcome=await withTenant(session,client=>idempotent(client,req,session,'core.context.provision',command,async()=>{
     const result=input.reuseManagerAccount
      ?await client.query('SELECT core.reprovision_child_with_manager($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS data',[randomUUID(),input.name,input.organizationType,input.primaryColor,input.secondaryColor,input.logoUrl,input.modules,input.managerName,input.managerEmail,correlationId])
      :await client.query('SELECT core.provision_child_with_manager($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS data',[randomUUID(),input.name,input.organizationType,input.primaryColor,input.secondaryColor,input.logoUrl,input.modules,input.managerName,input.managerEmail,password.salt,password.hash,JSON.stringify(password.params),correlationId]);
     if(input.initialStructure)await client.query('SELECT core.partner_structure($1,$2,$3::jsonb,$4)',[result.rows[0].data.id,'initialize',JSON.stringify(input.initialStructure),correlationId]);
     return {status:201,body:result.rows[0].data};
    }));send(res,outcome.status,outcome.body,correlationId);return true;
   }
   fail(405,'METHOD_NOT_ALLOWED','Método não permitido');
  }catch(error){if(error.code==='P0001')fail(409,'CONTEXT_HAS_DEPENDENCIES',error.message==='CHILDREN_EXIST'?'Este parceiro possui espaços. Remova os espaços antes de excluir o parceiro.':'Este ambiente possui cadastros, equipamentos ou túneis. Trate essas dependências antes de excluir.');if(error.code==='22023')fail(400,'CONFIRMATION_REQUIRED','Digite o nome exato do ambiente para excluir.');throw mapHierarchyError(error);}
 };
}
