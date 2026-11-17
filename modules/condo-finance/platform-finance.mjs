import {createCipheriv,createDecipheriv,createHash,randomBytes,timingSafeEqual} from 'node:crypto';

const failure=(status,code,message)=>Object.assign(new Error(message),{status,code});
const vaultKey=()=>{const key=Buffer.from(process.env.FINANCE_SECRET_KEY||process.env.COWORK_PAYMENT_SECRET_KEY||'','base64');if(key.length!==32)throw failure(503,'FINANCE_VAULT_UNAVAILABLE','Cofre financeiro indisponível.');return key;};
const associatedData=scope=>`${scope.tenantId}:${scope.contextId}:platform-asaas-v1`;
export function sealFinanceKey(value,scope){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',vaultKey(),iv);cipher.setAAD(Buffer.from(associatedData(scope)));const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return {iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')};}
export function openFinanceKey(box,scope){const decipher=createDecipheriv('aes-256-gcm',vaultKey(),Buffer.from(box.iv,'base64'));decipher.setAAD(Buffer.from(associatedData(scope)));decipher.setAuthTag(Buffer.from(box.tag,'base64'));return Buffer.concat([decipher.update(Buffer.from(box.data,'base64')),decipher.final()]).toString('utf8');}
const base=environment=>environment==='production'?'https://api.asaas.com/v3':'https://api-sandbox.asaas.com/v3';
const asaasFailureDetail=payload=>{
 const errors=Array.isArray(payload?.errors)?payload.errors:[];
 const detail=errors.map(item=>String(item?.description||item?.message||'').trim()).filter(Boolean).join(' ')
  ||String(payload?.message||payload?.error||'').trim();
 // The provider response is useful to correct a webhook setup, but keep it short
 // and remove line breaks before it reaches an operator-facing screen.
 return detail.replace(/[\r\n]+/g,' ').slice(0,220);
};
async function asaasGet(key,environment,pathname,fetchImpl){
 const response=await fetchImpl(`${base(environment)}${pathname}`,{headers:{access_token:key,accept:'application/json','User-Agent':'NodeOS/1.0'},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw failure(response.status===401?400:502,'ASAAS_READ_FAILED',response.status===401?'Chave Asaas não autorizada.':'Não foi possível consultar o Asaas agora.');
 return response.json();
}
async function asaasPost(key,environment,pathname,payload,fetchImpl){
 const response=await fetchImpl(`${base(environment)}${pathname}`,{method:'POST',headers:{access_token:key,accept:'application/json','Content-Type':'application/json','User-Agent':'NodeOS/1.0'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
 const result=await response.json().catch(()=>null);
 if(!response.ok){
  const detail=asaasFailureDetail(result);
  throw failure(502,'ASAAS_WRITE_FAILED',detail?`O Asaas recusou esta etapa: ${detail}`:'O Asaas não confirmou a operação. Consulte a conta antes de repetir.');
 }
 return result;
}
async function asaasDelete(key,environment,pathname,fetchImpl){
 const response=await fetchImpl(`${base(environment)}${pathname}`,{method:'DELETE',headers:{access_token:key,accept:'application/json','User-Agent':'NodeOS/1.0'},signal:AbortSignal.timeout(10000)});
 if(!response.ok&&response.status!==404)throw failure(502,'ASAAS_WEBHOOK_CLEANUP_FAILED','Não foi possível substituir o webhook anterior.');
}
const publicConnection=connection=>connection?{connected:true,environment:connection.environment,keyHint:connection.keyHint,webhookVerified:connection.webhookVerified,webhookConfigured:connection.webhookConfigured,lastSyncAt:connection.lastSyncAt,lastError:connection.lastError,snapshot:connection.snapshot}:{connected:false,snapshot:null};
const safeNumber=value=>typeof value==='number'&&Number.isFinite(value)?value:0;
const compactStatistic=item=>({count:safeNumber(item?.totalCount??item?.count),totalValue:safeNumber(item?.totalValue??item?.value),netValue:safeNumber(item?.totalNetValue??item?.netValue)});
const compactPayment=item=>({id:String(item.id||''),description:String(item.description||'').slice(0,180),value:safeNumber(item.value),netValue:safeNumber(item.netValue),status:String(item.status||''),billingType:String(item.billingType||''),dueDate:item.dueDate||null,paymentDate:item.paymentDate||null,externalReference:item.externalReference||null});
const compactTransaction=item=>({id:String(item.id||''),date:item.date||null,description:String(item.description||'').slice(0,180),value:safeNumber(item.value),balance:safeNumber(item.balance),type:String(item.type||'')});

export function platformFinanceWebhook({query,readJson,send,fail}){return async(req,res,url,cid)=>{
 const target=url.pathname.match(/^\/v1\/public\/platform-finance\/asaas\/([0-9a-f-]{36})$/i);
 if(!target)return false;
 if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método inválido.');
 const row=(await query('SELECT finance.webhook_scope($1) AS hash',[target[1]])).rows[0];
 const supplied=req.headers['asaas-access-token'];
 const received=typeof supplied==='string'?createHash('sha256').update(supplied).digest():Buffer.alloc(0);
 const expected=typeof row?.hash==='string'?Buffer.from(row.hash,'hex'):Buffer.alloc(0);
 if(expected.length!==32||received.length!==32||!timingSafeEqual(expected,received))fail(401,'FINANCE_WEBHOOK_DENIED','Webhook não autorizado.');
 const body=await readJson(req),payment=body.payment||{};
 if(typeof body.id!=='string'||!/^PAYMENT_[A-Z_]+$/.test(body.event)||typeof payment.id!=='string'||typeof payment.status!=='string'||!payment.id||!payment.status)fail(400,'FINANCE_WEBHOOK_INVALID','Evento de cobrança inválido.');
 const at=new Date(body.dateCreated||Date.now());if(Number.isNaN(at.getTime()))fail(400,'FINANCE_WEBHOOK_INVALID','Data do evento inválida.');
 await query('SELECT finance.accept_event($1,$2,$3,$4,$5,$6)',[target[1],body.id,body.event,payment.id,payment.status,at.toISOString()]);
 send(res,200,{received:true},cid);return true;
};}

export function platformFinanceHandler({withTenant,readJson,send,fail,sameOrigin,fetchImpl=fetch,publicBaseUrl=process.env.NODUOS_PUBLIC_BASE_URL}){
 const connection=async session=>(await withTenant(session,c=>c.query('SELECT finance.connection() AS item'))).rows[0].item;
 return async function handle(req,res,url,session,cid){
  if(!url.pathname.startsWith('/v1/platform-finance'))return false;
  const kind=session.user.contextKind,manager=['owner','admin'].includes(session.role);
  if(!manager||!['partner','master','organization'].includes(kind))fail(403,'FINANCE_SCOPE_DENIED','Financeiro disponível apenas para a gestão deste ambiente.');
  if(req.method==='GET'&&url.pathname==='/v1/platform-finance'){
   const own=publicConnection(await connection(session));
   const charges=(await withTenant(session,c=>c.query('SELECT id,provider_id AS "providerId",target_context_id AS "targetContextId",source_kind AS "sourceKind",source_id AS "sourceId",status,billing_type AS "billingType",amount,due_date AS "dueDate",description,customer_name AS "customerName",invoice_url AS "invoiceUrl",created_at AS "createdAt" FROM finance.charges WHERE tenant_id=$1 AND context_id=$2 ORDER BY created_at DESC LIMIT 50',[session.tenantId,session.contextId]))).rows;
   const items=kind!=='organization'?(await withTenant(session,c=>c.query('SELECT finance.child_summary() AS items'))).rows[0].items:undefined;
   send(res,200,{scope:kind,...own,charges,items},cid);return true;
  }
  if(req.method==='GET'&&url.pathname==='/v1/platform-finance/targets'){
   if(kind!=='organization'){
    const result=(await withTenant(session,c=>c.query('SELECT core.context_children() AS children'))).rows[0].children;
    const expected=kind==='master'?'partner':'organization';
    send(res,200,{items:(result?.items||[]).filter(item=>item.kind===expected&&item.status==='active').map(item=>({id:item.id,name:item.name,kind:item.kind}))},cid);return true;
   }
   const items=await withTenant(session,async c=>{
    const people=(await c.query("SELECT id,name,email FROM ops.people WHERE tenant_id=$1 AND context_id=$2 AND status='active' ORDER BY name LIMIT 100",[session.tenantId,session.contextId])).rows.map(item=>({id:item.id,label:item.name,email:item.email,kind:'person'}));
    const stays=(await c.query("SELECT id,guest_name AS label,document AS " + '"document"' + " FROM flat.stays WHERE tenant_id=$1 AND context_id=$2 AND status IN ('scheduled','checked_in','checked_out') ORDER BY check_in DESC LIMIT 100",[session.tenantId,session.contextId])).rows.map(item=>({...item,kind:'flat_stay'}));
    const bookings=(await c.query("SELECT id,contact_name AS label,contact_email AS email,quoted_cents AS " + '"quotedCents"' + " FROM cowork.bookings WHERE tenant_id=$1 AND context_id=$2 AND status NOT IN ('cancelled','expired') AND checkout_id IS NULL ORDER BY created_at DESC LIMIT 100",[session.tenantId,session.contextId])).rows.map(item=>({...item,kind:'cowork_booking'}));
    return [...people,...stays,...bookings];
   });
   send(res,200,{items},cid);return true;
  }
  if(req.method==='PUT'&&url.pathname==='/v1/platform-finance/connection'){
   sameOrigin(req);const body=await readJson(req);
   if(!['production','sandbox'].includes(body.environment)||typeof body.apiKey!=='string'||body.apiKey.length<20||body.apiKey.length>300||/\s/.test(body.apiKey))fail(400,'FINANCE_INPUT','Informe o ambiente e uma chave Asaas válida.');
   if(!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(publicBaseUrl||''))fail(503,'FINANCE_PUBLIC_URL_UNAVAILABLE','Endereço público do NodeOS indisponível para receber eventos financeiros.');
   await asaasGet(body.apiKey,body.environment,'/finance/balance',fetchImpl);
   const existing=await connection(session),encrypted=sealFinanceKey(body.apiKey,session),webhookToken=randomBytes(32).toString('base64url');
   const webhookUrl=`${publicBaseUrl}/api/v1/public/platform-finance/asaas/${session.contextId}`;
   const webhook=await asaasPost(body.apiKey,body.environment,'/webhooks',{name:`NodeOS Finance ${session.contextId.slice(0,8)}`,url:webhookUrl,email:session.user.email,enabled:true,interrupted:false,apiVersion:3,authToken:webhookToken,sendType:'SEQUENTIALLY',events:['PAYMENT_CREATED','PAYMENT_UPDATED','PAYMENT_CONFIRMED','PAYMENT_RECEIVED','PAYMENT_OVERDUE','PAYMENT_REFUNDED','PAYMENT_DELETED']},fetchImpl);
   if(typeof webhook?.id!=='string'||!webhook.id)fail(502,'ASAAS_WEBHOOK_FAILED','O Asaas não confirmou o webhook financeiro.');
   await withTenant(session,async c=>{
    // Bind the encrypted payload explicitly as jsonb. PostgreSQL otherwise sees
    // the placeholder as an unresolved value while resolving the secure function.
    await c.query('SELECT finance.save_connection($1::text,$2::jsonb,$3::text,$4::text)',[body.environment,JSON.stringify(encrypted),body.apiKey.slice(-4),createHash('sha256').update(webhookToken).digest('hex')]);
    await c.query('SELECT finance.save_webhook($1,$2)',[webhook.id,webhookUrl]);
    await c.query("INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES($1,$2,$3,'finance.asaas.connected','FinanceAccount',$4::text,$5,jsonb_build_object('environment',$6))",[session.tenantId,session.contextId,session.userId,session.contextId,cid,body.environment]);
   });
   if(existing?.webhookId)await asaasDelete(body.apiKey,body.environment,`/webhooks/${encodeURIComponent(existing.webhookId)}`,fetchImpl).catch(()=>{});
   send(res,200,{scope:kind,...publicConnection(await connection(session))},cid);return true;
  }
  if(req.method==='POST'&&url.pathname==='/v1/platform-finance/refresh'){
   sameOrigin(req);const current=await connection(session);if(!current)fail(409,'FINANCE_NOT_CONNECTED','Conecte a conta Asaas deste ambiente.');
   if(current.lastSyncAt&&Date.now()-new Date(current.lastSyncAt).getTime()<60000)fail(429,'FINANCE_REFRESH_LIMIT','Aguarde um minuto para atualizar novamente.');
   const key=openFinanceKey(current.keyCiphertext,session);
   const [balance,payments,transactions,pending,overdue,received]=await Promise.all([
    asaasGet(key,current.environment,'/finance/balance',fetchImpl),
    asaasGet(key,current.environment,'/payments?limit=30&offset=0',fetchImpl),
    asaasGet(key,current.environment,'/financialTransactions?limit=30&offset=0',fetchImpl),
    ...['PENDING','OVERDUE','RECEIVED'].map(status=>asaasGet(key,current.environment,`/finance/payment/statistics?status=${status}`,fetchImpl))
   ]);
   const snapshot={balance:safeNumber(balance.balance),stats:{pending:compactStatistic(pending),overdue:compactStatistic(overdue),received:compactStatistic(received)},payments:(payments.data||[]).map(compactPayment),transactions:(transactions.data||[]).map(compactTransaction),paymentsTotal:safeNumber(payments.totalCount),transactionsTotal:safeNumber(transactions.totalCount),sampledAt:new Date().toISOString()};
   await withTenant(session,async c=>{await c.query('SELECT finance.save_snapshot($1::jsonb,NULL::text)',[JSON.stringify(snapshot)]);for(const payment of snapshot.payments){await c.query('UPDATE finance.charges SET status=$1,updated_at=now() WHERE tenant_id=$2 AND context_id=$3 AND provider_id=$4',[payment.status,session.tenantId,session.contextId,payment.id]);}await c.query("INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES($1,$2,$3,'finance.asaas.refreshed','PartnerFinance',$4::text,$5,'{}'::jsonb)",[session.tenantId,session.contextId,session.userId,session.contextId,cid]);});
   send(res,200,{scope:kind,...publicConnection(await connection(session))},cid);return true;
  }
  if(req.method==='POST'&&url.pathname==='/v1/platform-finance/charges'){
   sameOrigin(req);const current=await connection(session);if(!current)fail(409,'FINANCE_NOT_CONNECTED','Conecte a conta Asaas deste ambiente.');
   const body=await readJson(req),id=String(req.headers['idempotency-key']||'');
   if(!/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(id))fail(400,'FINANCE_IDEMPOTENCY_REQUIRED','Identificador da operação inválido.');
   const name=String(body.customerName||'').trim(),document=String(body.customerDocument||'').replace(/\D/g,''),email=String(body.customerEmail||'').trim(),description=String(body.description||'').trim();
   const cents=body.amountCents,due=String(body.dueDate||''),method=body.billingType;
   if(name.length<2||name.length>120||![11,14].includes(document.length)||email.length>150||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||description.length<2||description.length>300||!Number.isSafeInteger(cents)||cents<100||cents>100000000||!/^\d{4}-\d{2}-\d{2}$/.test(due)||!['PIX','BOLETO','CREDIT_CARD','UNDEFINED'].includes(method))fail(400,'FINANCE_INPUT','Revise pagador, valor, vencimento e forma de cobrança.');
   const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   if(due<today||Number.isNaN(Date.parse(`${due}T12:00:00Z`)))fail(400,'FINANCE_INPUT','O vencimento deve ser hoje ou uma data futura.');
   const targetContextId=kind==='organization'?null:String(body.targetContextId||'');
   const sourceKind=kind==='organization'?String(body.sourceKind||'manual'):'manual';
   const sourceId=sourceKind==='manual'?null:String(body.sourceId||'');
   const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
   if((kind!=='organization'&&!uuid.test(targetContextId))||!['manual','person','flat_stay','cowork_booking'].includes(sourceKind)||(sourceKind!=='manual'&&!uuid.test(sourceId)))fail(400,'FINANCE_TARGET_INVALID','Selecione um destinatário válido para esta cobrança.');
   const input={name,document,email,description,cents,due,method,targetContextId,sourceKind,sourceId},fingerprint=createHash('sha256').update(JSON.stringify(input)).digest('hex');
   const inserted=await withTenant(session,async c=>{const saved=await c.query("INSERT INTO finance.charges(id,tenant_id,context_id,request_hash,billing_type,amount,due_date,description,customer_name,customer_document,customer_email,created_by,target_context_id,source_kind,source_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT(id) DO NOTHING RETURNING id",[id,session.tenantId,session.contextId,fingerprint,method,cents/100,due,description,name,document,email||null,session.userId,targetContextId,sourceKind,sourceId]);return saved.rowCount===1;});
   if(!inserted){const existing=(await withTenant(session,c=>c.query('SELECT request_hash,status,provider_id,invoice_url FROM finance.charges WHERE id=$1 AND tenant_id=$2 AND context_id=$3',[id,session.tenantId,session.contextId]))).rows[0];if(!existing||existing.request_hash!==fingerprint)fail(409,'FINANCE_IDEMPOTENCY_CONFLICT','Esta operação já foi usada com outros dados.');if(!existing.provider_id)fail(409,'FINANCE_UNCERTAIN','A cobrança está em conferência. Verifique no Asaas antes de tentar novamente.');send(res,200,{id,providerId:existing.provider_id,status:existing.status,invoiceUrl:existing.invoice_url},cid);return true;}
   const key=openFinanceKey(current.keyCiphertext,session);
   try{
    const list=await asaasGet(key,current.environment,`/customers?cpfCnpj=${encodeURIComponent(document)}&limit=20`,fetchImpl);
    let customer=(list.data||[]).find(item=>String(item.cpfCnpj||'').replace(/\D/g,'')===document)?.id;
    if(!customer){const created=await asaasPost(key,current.environment,'/customers',{name,cpfCnpj:document,...(email?{email}:{})},fetchImpl);customer=created.id;}
    if(!customer)throw failure(502,'ASAAS_CUSTOMER_FAILED','O Asaas não confirmou o cadastro do pagador.');
    const payment=await asaasPost(key,current.environment,'/payments',{customer,billingType:method,value:cents/100,dueDate:due,description,externalReference:id},fetchImpl);
    if(!payment?.id)throw failure(502,'ASAAS_PAYMENT_FAILED','O Asaas não confirmou a cobrança.');
    const invoiceUrl=typeof payment.invoiceUrl==='string'&&/^https:\/\/([a-z0-9-]+\.)*asaas\.com\//i.test(payment.invoiceUrl)?payment.invoiceUrl:null;
    await withTenant(session,async c=>{await c.query('UPDATE finance.charges SET customer_id=$1,provider_id=$2,status=$3,invoice_url=$4,updated_at=now() WHERE id=$5 AND tenant_id=$6 AND context_id=$7',[customer,payment.id,payment.status||'PENDING',invoiceUrl,id,session.tenantId,session.contextId]);await c.query("INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES($1,$2,$3,'finance.charge.created','FinanceCharge',$4::text,$5,jsonb_build_object('providerId',$6::text,'amountCents',$7::integer))",[session.tenantId,session.contextId,session.userId,id,cid,payment.id,cents]);});
    send(res,201,{id,providerId:payment.id,status:payment.status||'PENDING',invoiceUrl},cid);return true;
   }catch(error){await withTenant(session,c=>c.query("UPDATE finance.charges SET status='uncertain',updated_at=now() WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND provider_id IS NULL",[id,session.tenantId,session.contextId])).catch(()=>{});throw error;}
  }
  return false;
 };
}
