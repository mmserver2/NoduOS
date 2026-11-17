import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from '/opt/noduos/releases/flat-task-photos-20261026-01/browser-test/node_modules/playwright/index.mjs';

const screenshots=process.env.NODUOS_FLAT_SCREENSHOT_DIR;
if(process.env.NODUOS_API_PORT!=='4410'||!screenshots?.includes('flow-test/screenshots'))throw new Error('Isolated visual test required');
await mkdir(screenshots,{recursive:true});

async function openAs(user,viewport){
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport,deviceScaleFactor:1});
 await context.route('https://nodeos.com.br/api/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/api/v1/stream-preview/'))return route.abort();
  const upstream=`http://127.0.0.1:4410${url.pathname.slice(4)}${url.search}`;
  try{const response=await route.fetch({url:upstream,timeout:10000});await route.fulfill({response});}
  catch(error){if(!/disposed|Target closed/.test(error.message))console.error(`Visual ${url.pathname}: ${error.message}`);await route.abort().catch(()=>{});}
 });
 const page=await context.newPage();
 await page.goto('https://nodeos.com.br/',{waitUntil:'domcontentloaded',timeout:15000});
 await page.getByLabel('E-mail').fill(user.email);
 await page.getByLabel('Senha',{exact:true}).fill(user.password);
 await page.getByRole('button',{name:/Entrar na minha conta/i}).click();
 await page.waitForTimeout(1300);
 assert.ok(!(await page.locator('body').innerText()).includes('Entrar na minha conta'),'Visual login failed');
 return {browser,page};
}

export async function uploadTaskPhotosInBrowser(user,photos){
 const {browser,page}=await openAs(user,{width:390,height:844});
 try{
  const task=page.locator('.flatx-task').filter({hasText:'Preparar unidade após saída'});
  await task.waitFor({timeout:8000});
  assert.equal(await task.locator('input[type=file]').count(),4);
  for(let index=0;index<4;index++){
   const buffer=Buffer.from(photos[index].split(',')[1],'base64');
   await task.locator('input[type=file]').nth(index).setInputFiles({name:`simulacao-${index+1}.jpg`,mimeType:'image/jpeg',buffer});
   await page.waitForFunction(count=>document.body.innerText.includes(`${count}/4 fotos`),index+1,{timeout:10000});
  }
  await page.screenshot({path:`${screenshots}/limpeza-fotos.png`,fullPage:true});
  await task.getByRole('button',{name:'Marcar concluída'}).click();
  await page.waitForFunction(()=>document.body.innerText.includes('Etapa da tarefa registrada.'),null,{timeout:10000});
  await page.screenshot({path:`${screenshots}/limpeza-concluida.png`,fullPage:true});
  console.log('PASS visual: equipe enviou quatro fotos e concluiu a limpeza no celular');
 }finally{await browser.close();}
}

export async function approveTaskInBrowser(user){
 const {browser,page}=await openAs(user,{width:1366,height:900});
 try{
  await page.getByRole('button',{name:'Equipe e preparo'}).click();
  const task=page.locator('.flatx-task').filter({hasText:'Preparar unidade após saída'});
  await task.waitFor({timeout:8000});
  await page.screenshot({path:`${screenshots}/administradora-conferencia.png`,fullPage:true});
  assert.equal(await task.locator('.flatx-photo-frame img').count(),4);
  await task.getByRole('button',{name:'Conferir e aprovar'}).click();
  await page.waitForFunction(()=>!document.body.innerText.includes('Conferir e aprovar'),null,{timeout:10000});
  await page.screenshot({path:`${screenshots}/administradora-aprovada.png`,fullPage:true});
  console.log('PASS visual: administradora conferiu quatro fotos e aprovou a tarefa');
 }finally{await browser.close();}
}

export async function checkReceptionInBrowser(user){
 const {browser,page}=await openAs(user,{width:1366,height:900});
 try{
  await page.getByRole('button',{name:'Hotelaria / Flat',exact:true}).click();
  await page.getByRole('button',{name:'Portaria'}).click();
  assert.ok((await page.locator('body').innerText()).includes('Fila de chegada e saída'));
  console.log('PASS visual: recepção abriu fila de chegada e saída');
 }finally{await browser.close();}
}
