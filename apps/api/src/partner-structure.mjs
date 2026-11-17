const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const deny=()=>{throw Object.assign(new Error('A estrutura é administrada pelo parceiro responsável. Solicite a alteração ao parceiro.'),{status:403,code:'STRUCTURE_PARTNER_ONLY'});};
export function requireStructurePartner(session){if(session?.user?.contextKind!=='partner'||session.user.canProvision!==true||!['owner','admin'].includes(session.role))deny();}
export function validateInitialStructure(input){
 if(input==null)return null;
 if(typeof input!=='object'||!Number.isInteger(input.blocks)||input.blocks<0||input.blocks>100||!Number.isInteger(input.unitsPerBlock)||input.unitsPerBlock<0||input.unitsPerBlock>500||(Math.max(1,input.blocks)*input.unitsPerBlock+input.blocks+(input.reception?1:0))>1000||!['unit','room'].includes(input.unitKind)||typeof input.reception!=='boolean'||input.layout!==undefined&&!['vertical','horizontal','mixed'].includes(input.layout))throw Object.assign(new Error('Confira os blocos e a quantidade de unidades ou salas (até 1.000 itens).'),{status:400,code:'STRUCTURE_INVALID'});
 return {blocks:input.blocks,unitsPerBlock:input.unitsPerBlock,unitKind:input.unitKind,reception:input.reception,...(input.layout?{layout:input.layout}:{})};
}
export function blockManagerStructureWrite(req,url,session){
 if(['GET','HEAD','OPTIONS'].includes(req.method))return;
 if(session?.user?.contextKind!=='organization')return;
 if(/^\/v1\/(?:spaces(?:\/|$)|people\/access-spaces(?:\/|$)|community\/spaces(?:\/|$))/.test(url.pathname)||req.method==='POST'&&url.pathname==='/v1/flat/units')deny();
}
export function partnerStructureHandler({withTenant,readJson,send,fail,idempotent,sameOrigin}){
 return async(req,res,url,session,cid)=>{
  const match=/^\/v1\/hierarchy\/([0-9a-f-]{36})\/structure$/.exec(url.pathname);if(!match)return false;
  requireStructurePartner(session);
  if(!['GET','POST','PATCH'].includes(req.method))fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  try{
   if(req.method==='GET'){const result=await withTenant(session,async c=>(await c.query('SELECT core.partner_structure($1,$2,$3::jsonb,$4) AS data',[match[1],'list','{}',cid])).rows[0].data);send(res,200,result,cid);return true;}
   sameOrigin(req);const input=await readJson(req);if(!input||typeof input!=='object'||Array.isArray(input))fail(400,'STRUCTURE_INVALID','Confira os dados do espaço.');if(req.method==='PATCH'&&!uuid.test(input.id||''))fail(400,'STRUCTURE_INVALID','Escolha um espaço existente.');
   const outcome=await withTenant(session,c=>idempotent(c,req,session,'partner.structure.'+req.method,{child:match[1],input},async()=>({status:req.method==='POST'?201:200,body:(await c.query('SELECT core.partner_structure($1,$2,$3::jsonb,$4) AS data',[match[1],req.method==='POST'?(input.action==='batch'?'batch':input.action==='configure'?'configure':'add'):'edit',JSON.stringify(input),cid])).rows[0].data})));
   send(res,outcome.status,outcome.body,cid);return true;
  }catch(error){if(error.code==='42501')fail(403,'STRUCTURE_PARTNER_ONLY','Somente o parceiro responsável pode editar a estrutura deste cliente.');if(['23514','23503','22023','22P02'].includes(error.code))fail(400,'STRUCTURE_INVALID','Confira o nome, tipo, capacidade e espaço superior.');if(error.code==='23505')fail(409,'STRUCTURE_CONFLICT','Já existe um espaço com esse nome.');throw error;}
 };
}
