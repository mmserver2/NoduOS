import {randomUUID,createHash} from 'node:crypto';
import {photoManagement,photoId,sendPhoto} from './cowork-photos.mjs';
import {validateRoom,listPublicRooms,roomManagement} from './cowork-rooms.mjs';
import {publicCommercialState} from './cowork-booking.mjs';
const error=(message,status=400,code='COWORK_VALIDATION')=>{throw Object.assign(new Error(message),{status,code});};
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const string=(v,label,max,required=true)=>{if(typeof v!=='string'||v.trim().length>max||(required&&!v.trim()))error(label+' inválido.');return v.trim();};
export function validateSite(input){
 const slug=string(input.slug,'Endereço da página',64);if(!/^[a-z0-9][a-z0-9-]{2,63}$/.test(slug))error('Use de 3 a 64 letras minúsculas, números ou hífen no endereço.');
 if(typeof input.published!=='boolean'||!Number.isInteger(input.version))error('Recarregue a configuração.');
 const c=input.config;if(!c||!Array.isArray(c.types)||c.types.length>30)error('Catálogo inválido.');
 const gallery=c.gallery??[];if(!Array.isArray(gallery)||gallery.length>8||gallery.some(p=>typeof p!=='string'||!/^\/api\/v1\/public\/cowork-media\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(p)))error('Use até 8 fotos enviadas para a galeria geral.');
 const used=new Set();const types=c.types.map(t=>{
  if(!uuid(t.id)||used.has(t.id))error('Identificador de tipo inválido.');used.add(t.id);
  const prices={};for(const key of ['hour','half','full','month']){const price=t.prices?.[key];if(price!==null&&(!Number.isSafeInteger(price)||price<100||price>100000000))error('Preços devem ser em centavos, a partir de R$ 1,00, ou vazios.');prices[key]=price;}
  if(typeof t.active!=='boolean'||(t.capacity!==null&&(!Number.isInteger(t.capacity)||t.capacity<1||t.capacity>500)))error('Capacidade ou estado inválido.');
  if(!Array.isArray(t.photos)||t.photos.length>8)error('Use até 8 fotos por tipo.');
  const photos=t.photos.filter(photo=>photo!=='').map(photo=>{const u=string(photo,'Foto',2048);if(/^\/api\/v1\/public\/cowork-media\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(u))return u;let url;try{url=new URL(u);}catch{error('Foto deve ter endereço HTTPS.');}if(url.protocol!=='https:'||url.username||url.password)error('Foto deve usar HTTPS sem credenciais.');return u;});
  return {id:t.id,name:string(t.name,'Nome',80),description:string(t.description??'','Descrição',400,false),capacity:t.capacity,active:t.active,photos,prices};
 });
 if(input.published&&!types.some(t=>t.active))error('Adicione ao menos um tipo ativo antes de publicar.');
 return {slug,published:input.published,version:input.version,config:{types,gallery,headline:string(c.headline,'Título',120),description:string(c.description??'','Apresentação',500,false),contact:string(c.contact??'','Contato público',160,false),address:string(c.address??'','Endereço público',300,false),periodRules:string(c.periodRules??'','Regras dos períodos',1000,false),privacyNotice:string(c.privacyNotice,'Aviso de dados',1500),acceptRequests:c.acceptRequests===true,timezone:'America/Sao_Paulo'}};
}
export function quoteRequest(body,site,now=new Date()){
 const t=site.config.types.find(t=>t.id===body.typeId&&t.active);if(!t)error('Tipo de sala indisponível.',404);
 if(!['hour','half','full','month'].includes(body.mode)||!Number.isSafeInteger(t.prices[body.mode]))error('Modalidade indisponível.');
 if(!Number.isInteger(body.version)||body.version!==site.version)error('A tabela mudou. Atualize a página antes de continuar.',409,'COWORK_VERSION');
 const date=string(body.date,'Data',10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)error('Data inválida.');
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);const days=(Date.parse(date)-Date.parse(today))/86400000;if(days<0||days>365)error('Escolha uma data entre hoje e os próximos 365 dias.');
 const time=string(body.time??'','Horário',5,false);if(time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))error('Horário inválido.');
 const hours=body.mode==='hour'?body.hours:1;if(!Number.isInteger(hours)||hours<1||hours>12)error('Escolha entre 1 e 12 horas.');
 return {typeId:t.id,typeName:t.name,mode:body.mode,date,time,hours,totalCents:t.prices[body.mode]*hours,version:site.version};
}
export function validateContact(body){
 const name=string(body.name,'Nome',120);if(name.length<2)error('Informe seu nome completo.');
 const email=string(body.email,'E-mail',254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))error('E-mail inválido.');
 const phone=string(body.phone,'Telefone',30);if(!/^[+\d()\s-]+$/.test(phone)||phone.replace(/\D/g,'').length<10||phone.replace(/\D/g,'').length>15)error('Telefone inválido.');
 if(body.acknowledged!==true)error('Confirme a leitura do aviso de uso dos dados.');
 return {name,email,phone,note:string(body.note??'','Observação',1000,false)};
}
export function coworkHandler({query,withTenant,readJson,send,fail,rateLimit,clientIp,requireCapability,enabledModules,audit}){
 const resolve=async slug=>{const site=(await query('SELECT cowork.public_site($1) AS site',[slug])).rows[0]?.site;if(!site)fail(404,'COWORK_NOT_FOUND','Página não publicada ou indisponível.');return site;};
 return {
  async public(req,res,url,cid){
   const photo=url.pathname.match(/^\/v1\/public\/cowork-media\/([0-9a-f-]{36})\/([0-9a-f-]{36})$/);if(photo&&req.method==='GET'){const d=(await query('SELECT cowork.public_photo($1,$2) AS data',[photo[1],photo[2]])).rows[0]?.data;if(!d)fail(404,'PHOTO_NOT_FOUND','Foto indisponível.');sendPhoto(res,d);return true;}
   const m=url.pathname.match(/^\/v1\/public\/cowork\/([a-z0-9-]{3,64})(?:\/(quote|requests|rooms))?$/);if(!m)return false;
   const site=await resolve(m[1]);
   if(req.method==='GET'&&!m[2]){const {tenantId,contextId,...safe}=site;const data=await withTenant({...site,userId:''},async c=>({counts:(await c.query("SELECT type_id,count(*)::integer AS count FROM cowork.rooms WHERE context_id=$1 AND status='active' GROUP BY type_id",[site.contextId])).rows,readiness:await publicCommercialState(c,site),schedule:(await c.query('SELECT schedule FROM cowork.commercial_settings WHERE context_id=$1',[site.contextId])).rows[0]?.schedule}));safe.config={...safe.config,types:safe.config.types.filter(t=>t.active).map(t=>({...t,roomCount:data.counts.find(r=>r.type_id===t.id)?.count??0}))};send(res,200,{...safe,paymentReady:data.readiness.paymentReady,accessReady:data.readiness.accessReady,mode:data.readiness.salesEnabled?'booking':'request_only',halfShifts:data.readiness.salesEnabled?data.schedule?.halfShifts??[]:[]},cid);return true;}
   if(req.method==='GET'&&m[2]==='rooms'){const typeId=url.searchParams.get('typeId');if(!site.config.types.some(t=>t.id===typeId&&t.active))fail(404,'ROOM_TYPE','Tipo indisponível.');const items=await withTenant({...site,userId:''},c=>listPublicRooms(c,site,typeId,url.searchParams.get('date')));send(res,200,{items,confirmed:false},cid);return true;}
   if(req.method!=='POST'||!m[2])fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   if(req.headers['x-noduos-csrf']!=='1')fail(403,'CSRF_REJECTED','Requisição rejeitada.');
   rateLimit('cowork:'+clientIp(req),m[2]==='quote'?60:10,10*60*1000);
   const body=await readJson(req);const q=quoteRequest(body,site);
   if(m[2]==='quote'){const room=await withTenant({...site,userId:''},c=>validateRoom(c,site,q,body.roomId));send(res,200,{...q,...room,confirmed:false,paymentReady:false,message:'Estimativa. Horário sujeito à análise; nenhum bloqueio de agenda.'},cid);return true;}
   if(!site.config.acceptRequests)fail(409,'REQUESTS_DISABLED','O espaço ainda não está recebendo solicitações.');
   const key=req.headers['idempotency-key'];if(!uuid(key))error('Identificador da solicitação inválido.');const contact=validateContact(body);
   const fp=createHash('sha256').update(JSON.stringify({...q,roomId:body.roomId,...contact})).digest('hex');
   const result=await withTenant({tenantId:site.tenantId,contextId:site.contextId,userId:''},async client=>{
    // Lock the site against concurrent pricing/publication changes before insertion.
    const locked=(await client.query('SELECT version,published,config FROM cowork.sites WHERE context_id=$1 FOR SHARE',[site.contextId])).rows[0];
    const existing=(await client.query('SELECT id,fingerprint FROM cowork.requests WHERE context_id=$1 AND idempotency_key=$2',[site.contextId,key])).rows[0];
    if(existing){if(existing.fingerprint!==fp)error('Esta solicitação já foi usada com outros dados.',409);return existing.id;}
    if(!locked?.published||locked.version!==site.version||!locked.config.acceptRequests)error('A configuração mudou. Atualize a página.',409);
    const room=await validateRoom(client,site,q,body.roomId);
    const id=randomUUID();
    const inserted=await client.query(`INSERT INTO cowork.requests(id,tenant_id,context_id,idempotency_key,fingerprint,type_id,type_name,mode,desired_date,desired_time,hours,total_cents,site_version,name,email,phone,note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT(context_id,idempotency_key) DO NOTHING RETURNING id`,[id,site.tenantId,site.contextId,key,fp,q.typeId,q.typeName,q.mode,q.date,q.time,q.hours,q.totalCents,q.version,contact.name,contact.email,contact.phone,contact.note]);
    if(!inserted.rowCount){const old=(await client.query('SELECT id,fingerprint FROM cowork.requests WHERE context_id=$1 AND idempotency_key=$2',[site.contextId,key])).rows[0];if(old.fingerprint!==fp)error('Solicitação conflitante.',409);return old.id;}
    await client.query('UPDATE cowork.requests SET room_id=$1,room_name=$2 WHERE id=$3',[room.roomId,room.roomName,id]);
    await client.query(`INSERT INTO core.audit_log(tenant_id,context_id,action,resource_type,resource_id,correlation_id,metadata) VALUES($1,$2,'cowork.request.received','CoworkRequest',$3,$4,'{"source":"public","accessGranted":false}')`,[site.tenantId,site.contextId,id,cid]);return id;
   });
   send(res,201,{id:result,status:'received',confirmed:false,paymentStatus:'not_created',accessStatus:'not_granted'},cid);return true;
  },
  async private(req,res,url,session,cid){
   if(!url.pathname.startsWith('/v1/cowork/'))return false;
   requireCapability(session,'condo.reservations.write');await enabledModules(session,'condo.reservations');
   if(!['owner','admin'].includes(session.role)||session.user.organizationType!=='coworking')fail(403,'COWORK_SCOPE','Apenas gestores de cowork podem acessar esta gestão.');
   if(await photoManagement(req,res,url,session,cid,{withTenant,readJson,send,audit,rateLimit,clientIp}))return true;
   if(await roomManagement(req,res,url,session,cid,{withTenant,readJson,send,audit}))return true;
   const base='/v1/cowork/site';
   if(req.method==='GET'&&url.pathname===base){const data=await withTenant(session,async c=>({site:(await c.query('SELECT slug,published,config,version FROM cowork.sites WHERE context_id=$1',[session.contextId])).rows[0]??null,brand:(await c.query('SELECT core.effective_brand() AS brand')).rows[0].brand}));send(res,200,data,cid);return true;}
   if(req.method==='PUT'&&url.pathname===base){const input=validateSite(await readJson(req));try{await withTenant(session,async c=>{
    for(const p of [...input.config.gallery,...input.config.types.flatMap(t=>t.photos)]){if(p.startsWith('/')){const id=photoId(p,session.contextId);if(!id||!(await c.query('SELECT id FROM cowork.photos WHERE id=$1 AND context_id=$2',[id,session.contextId])).rowCount)error('Foto não pertence a este espaço.');}}
    const old=(await c.query('SELECT version FROM cowork.sites WHERE context_id=$1 FOR UPDATE',[session.contextId])).rows[0];if((old?.version??0)!==input.version)error('Configuração alterada. Recarregue antes de salvar.',409);
    if(old)await c.query('UPDATE cowork.sites SET slug=$1,published=$2,config=$3,version=version+1,updated_at=now() WHERE context_id=$4',[input.slug,input.published,JSON.stringify(input.config),session.contextId]);
    else await c.query('INSERT INTO cowork.sites(context_id,tenant_id,slug,published,config) VALUES($1,$2,$3,$4,$5)',[session.contextId,session.tenantId,input.slug,input.published,JSON.stringify(input.config)]);
    await audit(c,session,'cowork.catalog.saved','CoworkSite',session.contextId,cid,{published:input.published});
   });}catch(e){if(e.code==='23505')error('Este endereço público já está em uso.',409);throw e;}send(res,200,{saved:true},cid);return true;}
   if(req.method==='GET'&&url.pathname==='/v1/cowork/requests'){const rows=await withTenant(session,c=>c.query('SELECT id,type_name,room_id,room_name,mode,desired_date::text,desired_time,hours,total_cents,name,email,phone,note,status,version,created_at FROM cowork.requests WHERE context_id=$1 ORDER BY created_at DESC LIMIT 200',[session.contextId]));send(res,200,{items:rows.rows},cid);return true;}
   const target=url.pathname.match(/^\/v1\/cowork\/requests\/([0-9a-f-]{36})$/);
   if(target&&req.method==='PATCH'){const b=await readJson(req);if(!['contacted','cancelled'].includes(b.status)||!Number.isInteger(b.version))error('Estado inválido.');await withTenant(session,async c=>{const r=await c.query("UPDATE cowork.requests SET status=$1,version=version+1,updated_at=now() WHERE id=$2 AND context_id=$3 AND version=$4 AND status<>'cancelled' RETURNING id",[b.status,target[1],session.contextId,b.version]);if(!r.rowCount)error('Solicitação alterada, cancelada ou não encontrada.',409);await audit(c,session,'cowork.request.'+b.status,'CoworkRequest',target[1],cid);});send(res,200,{saved:true},cid);return true;}
   fail(404,'NOT_FOUND','Recurso não encontrado.');
  }
 };
}
