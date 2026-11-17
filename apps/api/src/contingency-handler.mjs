const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function contingencyHandler({withTenant,readJson,sameOrigin,send,requireCapability,hasModule,audit}){
 return async function handle(req,res,url,session,correlationId){
  const match=/^\/v1\/voip\/units\/([0-9a-f-]{36})\/contingency$/i.exec(url.pathname);
  if(!match)return false;
  if(!uuid.test(match[1])){send(res,400,{error:{code:'INVALID_UNIT',message:'Unidade inválida.'}},correlationId);return true}
  if(!session||!['owner','admin'].includes(session.role)){send(res,403,{error:{code:'FORBIDDEN',message:'Acesso não autorizado.'}},correlationId);return true}
  if(!['GET','PUT'].includes(req.method)){send(res,405,{error:{code:'METHOD_NOT_ALLOWED',message:'Método não permitido.'}},correlationId);return true}
  requireCapability(session,req.method==='PUT'?'condo.voip.write':'condo.voip.read');
  if(!await hasModule(session)){send(res,403,{error:{code:'MODULE_DISABLED',message:'Interfonia indisponível neste ambiente.'}},correlationId);return true}
  let numbers;
  if(req.method==='PUT'){
   sameOrigin(req);const body=await readJson(req);
   numbers=body?.numbers;
   if(!Array.isArray(numbers)||numbers.length>5||numbers.some(n=>typeof n!=='string'||!/^\+[1-9][0-9]{7,14}$/.test(n))||new Set(numbers).size!==numbers.length){
    send(res,400,{error:{code:'INVALID_NUMBERS',message:'Informe até cinco números distintos com código do país.'}},correlationId);return true;
   }
  }
  const result=await withTenant(session,async c=>{
   let rows=await c.query(`SELECT id FROM voip.unit_call_policies WHERE tenant_id=$1 AND context_id=$2 AND unit_id=$3${req.method==='PUT'?' FOR UPDATE':''}`,[session.tenantId,session.contextId,match[1]]);
   if(rows.rowCount===0){
    const requests=await c.query("SELECT DISTINCT dial_code FROM voip.extension_requests WHERE tenant_id=$1 AND context_id=$2 AND unit_id=$3 AND status IN ('pending','provisioning','active')",[session.tenantId,session.contextId,match[1]]);
    // Never infer a number when the unit has none or conflicting extensions.
    if(requests.rowCount!==1)return null;
    if(req.method==='GET')return [];
    await c.query('INSERT INTO voip.unit_call_policies(tenant_id,context_id,unit_id,dial_code,enabled) VALUES($1,$2,$3,$4,true) ON CONFLICT(tenant_id,context_id,unit_id) DO NOTHING',[session.tenantId,session.contextId,match[1],requests.rows[0].dial_code]);
    rows=await c.query('SELECT id FROM voip.unit_call_policies WHERE tenant_id=$1 AND context_id=$2 AND unit_id=$3 FOR UPDATE',[session.tenantId,session.contextId,match[1]]);
   }
   if(rows.rowCount!==1)return null;
   const id=rows.rows[0].id;
   if(req.method==='PUT'){
    await c.query('DELETE FROM voip.unit_contingency_phones WHERE policy_id=$1',[id]);
    for(let i=0;i<numbers.length;i++)await c.query('INSERT INTO voip.unit_contingency_phones(policy_id,priority,international_number) VALUES($1,$2,$3)',[id,i+1,numbers[i].slice(1)]);
    await audit(c,session,'nodevoice.contingency.updated','VoipUnit',match[1],correlationId,{count:numbers.length});
   }
   const saved=await c.query('SELECT international_number FROM voip.unit_contingency_phones WHERE policy_id=$1 AND enabled=true ORDER BY priority',[id]);
   return saved.rows.map(row=>'+'+row.international_number);
  });
  if(result===null){send(res,404,{error:{code:'UNIT_ROUTE_NOT_FOUND',message:'Configure primeiro o ramal desta unidade.'}},correlationId);return true}
  send(res,200,{numbers:result},correlationId);return true;
 };
}
