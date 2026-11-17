import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {openFinanceKey} from '../modules/condo-finance/platform-finance.mjs';

const tenantId='9d52ef60-5530-489e-8f81-30748bb8f589';
const contextId='80ef78cf-8dea-4b90-aa3e-0ac5968bdd29';
const userId='b9e8fad3-22f2-498a-9e3c-ed539399a6ac';
const pool=new pg.Pool({host:'/var/run/postgresql',database:'noduos',user:'postgres',max:1});
const client=await pool.connect();
try{
  await client.query('BEGIN');
  const charge=(await client.query("SELECT id FROM finance.charges WHERE tenant_id=$1 AND context_id=$2 AND status='uncertain' AND provider_id IS NULL ORDER BY created_at DESC LIMIT 1",[tenantId,contextId])).rows[0];
  const event=(await client.query('SELECT provider_id,payment_status FROM finance.events WHERE tenant_id=$1 AND context_id=$2 ORDER BY received_at DESC LIMIT 1',[tenantId,contextId])).rows[0];
  const account=(await client.query('SELECT environment,key_ciphertext FROM finance.accounts WHERE tenant_id=$1 AND context_id=$2',[tenantId,contextId])).rows[0];
  if(!charge||!event||!account)throw new Error('No matching uncertain charge, event, or account.');
  const key=openFinanceKey(account.key_ciphertext,{tenantId,contextId});
  const base=account.environment==='production'?'https://api.asaas.com/v3':'https://api-sandbox.asaas.com/v3';
  const response=await fetch(`${base}/payments/${encodeURIComponent(event.provider_id)}`,{headers:{access_token:key,accept:'application/json'},signal:AbortSignal.timeout(15_000)});
  const payment=await response.json().catch(()=>null);
  if(!response.ok||!payment?.id)throw new Error(`Asaas payment lookup failed: ${response.status}`);
  const invoiceUrl=typeof payment.invoiceUrl==='string'&&/^https:\/\/([a-z0-9-]+\.)*asaas\.com\//i.test(payment.invoiceUrl)?payment.invoiceUrl:null;
  await client.query('UPDATE finance.charges SET customer_id=$1,provider_id=$2,status=$3,invoice_url=$4,updated_at=now(),last_event_at=now() WHERE id=$5 AND tenant_id=$6 AND context_id=$7',[payment.customer||null,payment.id,payment.status||event.payment_status||'PENDING',invoiceUrl,charge.id,tenantId,contextId]);
  await client.query("INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES($1,$2,$3,'finance.charge.reconciled','FinanceCharge',$4::text,$5,jsonb_build_object('providerId',$6::text))",[tenantId,contextId,userId,charge.id,randomUUID(),payment.id]);
  await client.query('COMMIT');
  console.log(`RECONCILED_CHARGE ${charge.id}`);
}catch(error){
  await client.query('ROLLBACK').catch(()=>{});
  throw error;
}finally{client.release();await pool.end();}
