import pg from 'pg';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {sealFinanceKey} from '../modules/condo-finance/platform-finance.mjs';

const key=String(process.env.ASAAS_API_KEY||'');
if(!key||key.length<20)throw new Error('ASAAS_API_KEY is required.');
if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL is required.');

const tenantId='9d52ef60-5530-489e-8f81-30748bb8f589';
const contextId='80ef78cf-8dea-4b90-aa3e-0ac5968bdd29';
const userId='b9e8fad3-22f2-498a-9e3c-ed539399a6ac';
const webhookUrl=`https://nodeos.com.br/api/v1/public/platform-finance/asaas/${contextId}`;
const headers={access_token:key,accept:'application/json','content-type':'application/json','user-agent':'NodeOS/1.0'};
const request=async(path,init={})=>{
  const response=await fetch(`https://api-sandbox.asaas.com/v3${path}`,{...init,headers:{...headers,...(init.headers||{})},signal:AbortSignal.timeout(15_000)});
  const body=await response.json().catch(()=>null);
  if(!response.ok)throw new Error(`Asaas HTTP ${response.status}: ${JSON.stringify(body?.errors||body?.message||'no detail').slice(0,240)}`);
  return body;
};

const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1});
let webhookId='';
try{
  await request('/finance/balance');
  const existing=await request('/webhooks?limit=100');
  for(const item of existing.data||[]){
    if(item.url===webhookUrl&&String(item.name||'').startsWith('NodeOS Finance ')){
      await request(`/webhooks/${encodeURIComponent(item.id)}`,{method:'DELETE'});
    }
  }
  const webhookToken=randomBytes(32).toString('base64url');
  const webhook=await request('/webhooks',{method:'POST',body:JSON.stringify({
    name:`NodeOS Finance ${contextId.slice(0,8)}`,
    url:webhookUrl,
    email:'finance@nodeos.com.br',
    enabled:true,
    interrupted:false,
    apiVersion:3,
    authToken:webhookToken,
    sendType:'SEQUENTIALLY',
    events:['PAYMENT_CREATED','PAYMENT_UPDATED','PAYMENT_CONFIRMED','PAYMENT_RECEIVED','PAYMENT_OVERDUE','PAYMENT_REFUNDED','PAYMENT_DELETED']
  })});
  if(typeof webhook?.id!=='string'||!webhook.id)throw new Error('Asaas returned no webhook id.');
  webhookId=webhook.id;
  const [balance,payments,transactions,pending,overdue,received]=await Promise.all([
    request('/finance/balance'),request('/payments?limit=30&offset=0'),request('/financialTransactions?limit=30&offset=0'),
    request('/finance/payment/statistics?status=PENDING'),request('/finance/payment/statistics?status=OVERDUE'),request('/finance/payment/statistics?status=RECEIVED')
  ]);
  const number=value=>typeof value==='number'&&Number.isFinite(value)?value:0;
  const summary=item=>({count:number(item?.totalCount??item?.count),totalValue:number(item?.totalValue??item?.value),netValue:number(item?.totalNetValue??item?.netValue)});
  const snapshot={balance:number(balance?.balance),stats:{pending:summary(pending),overdue:summary(overdue),received:summary(received)},payments:Array.isArray(payments?.data)?payments.data:[],transactions:Array.isArray(transactions?.data)?transactions.data:[],paymentsTotal:number(payments?.totalCount),transactionsTotal:number(transactions?.totalCount),sampledAt:new Date().toISOString()};
  const encrypted=sealFinanceKey(key,{tenantId,contextId});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId]);
    await client.query("SELECT set_config('app.context_id',$1,true)",[contextId]);
    await client.query("SELECT set_config('app.user_id',$1,true)",[userId]);
    await client.query('SELECT finance.save_connection($1::text,$2::jsonb,$3::text,$4::text)',['sandbox',JSON.stringify(encrypted),key.slice(-4),createHash('sha256').update(webhookToken).digest('hex')]);
    await client.query('SELECT finance.save_webhook($1,$2)',[webhook.id,webhookUrl]);
    await client.query('SELECT finance.save_snapshot($1::jsonb,NULL::text)',[JSON.stringify(snapshot)]);
    await client.query("INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES($1,$2,$3,'finance.asaas.connected','FinanceAccount',$4::text,$5,jsonb_build_object('environment','sandbox','provisionedBy','operator'))",[tenantId,contextId,userId,contextId,randomUUID()]);
    await client.query('COMMIT');
  }catch(error){
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  }finally{client.release();}
  console.log(`CONNECTED_WEBHOOK ${webhook.id}`);
}catch(error){
  if(webhookId)await request(`/webhooks/${encodeURIComponent(webhookId)}`,{method:'DELETE'}).catch(()=>{});
  console.error(`PROVISION_FAILED ${String(error?.message||error)}`);
  process.exitCode=1;
}finally{await pool.end();}
