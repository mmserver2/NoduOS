import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {sealFinanceKey,openFinanceKey,platformFinanceWebhook,platformFinanceHandler} from '../../modules/condo-finance/platform-finance.mjs';

test('Asaas key is sealed per tenant and context',()=>{
 const old=process.env.FINANCE_SECRET_KEY;process.env.FINANCE_SECRET_KEY=Buffer.alloc(32,7).toString('base64');
 try{const scope={tenantId:'a',contextId:'b'},sealed=sealFinanceKey('private-api-key',scope);assert.notEqual(JSON.stringify(sealed).includes('private-api-key'),true);assert.equal(openFinanceKey(sealed,scope),'private-api-key');assert.throws(()=>openFinanceKey(sealed,{tenantId:'a',contextId:'other'}));}
 finally{if(old===undefined)delete process.env.FINANCE_SECRET_KEY;else process.env.FINANCE_SECRET_KEY=old;}
});

test('webhook requires its own token and persists the event before acknowledgement',async()=>{
 const secret='different-webhook-token-value-1234567890',calls=[],hash=createHash('sha256').update(secret).digest('hex');
 const dependencies={query:async(sql,args)=>{calls.push([sql,args]);return {rows:[{hash}]};},readJson:async()=>({id:'evt_1',event:'PAYMENT_RECEIVED',dateCreated:'2026-10-26T12:00:00Z',payment:{id:'pay_1',status:'RECEIVED'}}),send:(res,status,body)=>{res.status=status;res.body=body;},fail:(status,code,message)=>{throw Object.assign(new Error(message),{status,code});}};
 const webhook=platformFinanceWebhook(dependencies),url=new URL('http://localhost/v1/public/platform-finance/asaas/00000000-0000-4000-8000-000000000001');
 await assert.rejects(()=>webhook({method:'POST',headers:{'asaas-access-token':'wrong'}},{},url,'cid'),error=>error.status===401);
 const result={};assert.equal(await webhook({method:'POST',headers:{'asaas-access-token':secret}},result,url,'cid'),true);assert.equal(result.status,200);assert.equal(calls.filter(([sql])=>sql.includes('accept_event')).length,1);
});

test('charge creation is scoped and a repeated request does not call Asaas again',async()=>{
 const old=process.env.FINANCE_SECRET_KEY;process.env.FINANCE_SECRET_KEY=Buffer.alloc(32,8).toString('base64');
 try{
  const session={tenantId:'tenant',contextId:'partner',userId:'actor',role:'owner',user:{contextKind:'partner'}},box=sealFinanceKey('valid-api-key',session),rows=new Map(),calls=[];
  const withTenant=async(_session,run)=>run({query:async(sql,args)=>{
   if(sql.includes('finance.connection()'))return {rows:[{item:{environment:'sandbox',keyCiphertext:box}}]};
   if(sql.startsWith('INSERT INTO finance.charges')){if(rows.has(args[0]))return {rowCount:0,rows:[]};rows.set(args[0],{request_hash:args[3]});return {rowCount:1,rows:[{id:args[0]}]};}
   if(sql.startsWith('SELECT request_hash'))return {rows:[rows.get(args[0])]};
   if(sql.startsWith('UPDATE finance.charges SET customer_id')){Object.assign(rows.get(args[4]),{provider_id:args[1],status:args[2],invoice_url:args[3]});return {rowCount:1}};
   return {rows:[],rowCount:1};
  }});
  const fetchImpl=async(url,init)=>{calls.push([url,init.method||'GET']);if(url.includes('/customers?'))return {ok:true,json:async()=>({data:[{id:'cus_1',cpfCnpj:'12345678901'}]})};if(url.endsWith('/payments'))return {ok:true,json:async()=>({id:'pay_1',status:'PENDING',invoiceUrl:'https://www.asaas.com/i/1'})};throw new Error('Unexpected Asaas request');};
  const deps={withTenant,readJson:async()=>({customerName:'Pessoa Exemplo',customerDocument:'12345678901',customerEmail:'example@test.invalid',description:'Mensalidade',amountCents:10000,dueDate:'2027-01-01',billingType:'PIX',targetContextId:'00000000-0000-4000-8000-000000000003'}),send:(res,status,body)=>{res.status=status;res.body=body;},fail:(status,code,message)=>{throw Object.assign(new Error(message),{status,code});},sameOrigin:()=>{},fetchImpl};
  const handler=platformFinanceHandler(deps),req={method:'POST',headers:{'idempotency-key':'00000000-0000-4000-8000-000000000002'}},url=new URL('http://localhost/v1/platform-finance/charges');
  const first={};assert.equal(await handler(req,first,url,session,'cid'),true);assert.equal(first.status,201);assert.equal(first.body.providerId,'pay_1');
  const second={};assert.equal(await handler(req,second,url,session,'cid'),true);assert.equal(second.status,200);assert.equal(calls.filter(([,method])=>method==='POST').length,1);
 }finally{if(old===undefined)delete process.env.FINANCE_SECRET_KEY;else process.env.FINANCE_SECRET_KEY=old;}
});

test('connection validates the account and provisions an authenticated payment webhook',async()=>{
 const old=process.env.FINANCE_SECRET_KEY;process.env.FINANCE_SECRET_KEY=Buffer.alloc(32,9).toString('base64');
 try{
  const session={tenantId:'tenant',contextId:'00000000-0000-4000-8000-000000000003',userId:'actor',role:'owner',user:{contextKind:'partner',email:'owner@example.invalid'}},calls=[];
  const withTenant=async(_session,run)=>run({query:async(sql,args)=>{calls.push([sql,args]);if(sql.includes('finance.connection()'))return {rows:[{item:null}]};return {rows:[],rowCount:1};}});
  const fetchImpl=async(url,init={})=>{calls.push([url,init]);if(url.endsWith('/finance/balance'))return {ok:true,json:async()=>({balance:0})};if(url.endsWith('/webhooks'))return {ok:true,json:async()=>({id:'webhook_1'})};throw new Error('Unexpected Asaas request');};
  const deps={withTenant,readJson:async()=>({environment:'sandbox',apiKey:'sandbox-key-value-which-is-long-enough'}),send:(res,status,body)=>{res.status=status;res.body=body;},fail:(status,code,message)=>{throw Object.assign(new Error(message),{status,code});},sameOrigin:()=>{},fetchImpl,publicBaseUrl:'https://nodeos.example'};
  const handler=platformFinanceHandler(deps),result={};
  await handler({method:'PUT',headers:{}},result,new URL('http://localhost/v1/platform-finance/connection'),session,'cid');
  assert.equal(result.status,200);assert.equal(calls.filter(([item])=>String(item).includes('/webhooks')).length,1);const webhookCall=calls.find(([item])=>String(item).includes('/webhooks'))[1];const payload=JSON.parse(webhookCall.body);assert.equal(payload.url,'https://nodeos.example/api/v1/public/platform-finance/asaas/00000000-0000-4000-8000-000000000003');assert.equal(payload.sendType,'SEQUENTIALLY');assert.equal(payload.authToken.length>=32,true);assert.equal(calls.some(([sql])=>String(sql).includes('finance.save_webhook')),true);
 }finally{if(old===undefined)delete process.env.FINANCE_SECRET_KEY;else process.env.FINANCE_SECRET_KEY=old;}
});
