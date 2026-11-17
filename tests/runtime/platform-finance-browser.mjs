import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {chromium} from '/opt/noduos/releases/flat-task-photos-20261026-01/browser-test/node_modules/playwright/index.mjs';

const release='/opt/noduos/releases/platform-finance-20261026-01';
const output=`${release}/browser-results`;
await mkdir(output,{recursive:true});
const web=spawn('python3',['-m','http.server','4174','--bind','127.0.0.1','--directory',`${release}/app/apps/web/dist`],{stdio:'ignore'});
let browser;
try{
 for(let n=0;n<20;n++){try{const response=await fetch('http://127.0.0.1:4174/');if(response.ok)break;}catch{}await new Promise(resolve=>setTimeout(resolve,200));}
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 for(const kind of ['master','partner','organization']){
  const context=await browser.newContext({viewport:kind==='master'?{width:1400,height:1000}:{width:390,height:850},deviceScaleFactor:1,serviceWorkers:'block'});
  const page=await context.newPage();
  const user={id:'00000000-0000-4000-8000-000000000001',name:'Teste NodeOS',email:'test@example.invalid',tenantId:'00000000-0000-4000-8000-000000000002',tenantName:'NodeOS Teste',contextId:'00000000-0000-4000-8000-000000000003',contextName:kind==='master'?'NodeOS Master':kind==='partner'?'2M TECNOLOGIAS':'Urban 750',contextKind:kind,role:'owner',canProvision:kind!=='organization',capabilities:['overview.read','hierarchy.read','settings.read']};
  const snapshot={balance:153.25,stats:{pending:{totalValue:550,count:2},overdue:{totalValue:0,count:0},received:{totalValue:1200,count:4}},payments:[],transactions:[],paymentsTotal:6,transactionsTotal:2,sampledAt:'2026-10-26T10:00:00Z'};
  await page.route(/\/api\/v1\//,async route=>{const url=new URL(route.request().url());let body={};if(url.pathname.endsWith('/auth/refresh'))body={accessToken:'x'.repeat(48),expiresIn:900,user};else if(url.pathname.endsWith('/ui/modules'))body={items:[]};else if(url.pathname.endsWith('/auth/contexts'))body={items:[]};else if(url.pathname.endsWith('/settings'))body={organization_name:user.contextName,primary_color:'#cad900'};else if(url.pathname.endsWith('/platform-finance/targets'))body={items:kind==='organization'?[{id:'00000000-0000-4000-8000-000000000004',kind:'person',label:'Cliente Exemplo',email:'cliente@example.invalid'}]:[{id:'00000000-0000-4000-8000-000000000005',kind:kind==='master'?'partner':'organization',name:kind==='master'?'2M TECNOLOGIAS':'Urban 750'}]};else if(url.pathname.endsWith('/platform-finance'))body={scope:kind,connected:true,environment:'sandbox',keyHint:'1234',webhookVerified:true,lastSyncAt:'2026-10-26T10:00:00Z',snapshot,charges:[],items:kind==='organization'?undefined:[{contextId:'00000000-0000-4000-8000-000000000005',name:kind==='master'?'2M TECNOLOGIAS':'Urban 750',connected:true,environment:'sandbox',snapshot,lastSyncAt:'2026-10-26T10:00:00Z'}]};else if(url.pathname.endsWith('/overview'))body={spaces:2,people:0,devices:0,devices_online:0};await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});});
  await page.goto('http://127.0.0.1:4174/',{waitUntil:'domcontentloaded'});
  if(kind!=='master')await page.getByRole('button',{name:'Menu'}).dispatchEvent('click');
  await page.getByRole('button',{name:'Financeiro',exact:true}).first().dispatchEvent('click');
  await page.getByRole('heading',{name:'Seu dinheiro, com contexto.'}).waitFor();
  await page.screenshot({path:`${output}/${kind}-overview.png`,fullPage:true});
  await page.getByRole('button',{name:'Nova cobrança'}).click();
  await page.getByRole('heading',{name:'Cobrar pelo Asaas'}).waitFor();
  await page.screenshot({path:`${output}/${kind}-charge.png`,fullPage:true});
  console.log(`PASS visual ${kind}: overview and charge form`);
  await context.close();
 }
}finally{await browser?.close();web.kill('SIGTERM');}
