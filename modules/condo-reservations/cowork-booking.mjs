import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {bookingPeriod,validateCancellation,validateSchedule} from './cowork-schedule.mjs';

const failBooking=(message,status=400,code='COWORK_BOOKING')=>{throw Object.assign(new Error(message),{status,code});};
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const hash=value=>createHash('sha256').update(value).digest('hex');
const publicSecret=()=>{const key=process.env.COWORK_BOOKING_TOKEN_KEY||'';if(key.length<32)failBooking('Reservas temporariamente indisponíveis.',503,'COWORK_SECRET_UNAVAILABLE');return key;};
const accessToken=(id,key)=>createHmac('sha256',publicSecret()).update(`${id}:${key}`).digest('base64url');
const masterKey=()=>{const key=Buffer.from(process.env.COWORK_PAYMENT_SECRET_KEY||'','base64');if(key.length!==32)failBooking('Cofre financeiro indisponível.',503,'COWORK_SECRET_UNAVAILABLE');return key;};
function sealSecret(value,scope){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',masterKey(),iv);cipher.setAAD(Buffer.from(scope));const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return {iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')};}
function openSecret(sealed,scope){const decipher=createDecipheriv('aes-256-gcm',masterKey(),Buffer.from(sealed.iv,'base64'));decipher.setAAD(Buffer.from(scope));decipher.setAuthTag(Buffer.from(sealed.tag,'base64'));return Buffer.concat([decipher.update(Buffer.from(sealed.data,'base64')),decipher.final()]).toString('utf8');}
const equalHash=(expected,input)=>{if(!expected||typeof input!=='string')return false;const a=Buffer.from(expected,'hex'),b=Buffer.from(hash(input),'hex');return a.length===b.length&&timingSafeEqual(a,b);};
const scopeKey=scope=>`${scope.tenantId}:${scope.contextId}:cowork-asaas-v1`;
const interval=(start,end)=>`[${start.toISOString()},${end.toISOString()})`;
const scopeFor=site=>({tenantId:site.tenantId,contextId:site.contextId,userId:''});
const bookingPublic=booking=>({id:booking.id,status:booking.status,paymentStatus:booking.payment_status,accessStatus:booking.access_status,roomName:booking.room_name,startsAt:booking.starts_at,endsAt:booking.ends_at,quotedCents:booking.quoted_cents,checkoutUrl:booking.checkout_url,holdExpiresAt:booking.hold_expires_at});

export function commercialReadiness(settings){
 const scheduleReady=Boolean(settings?.schedule&&Object.keys(settings.schedule).length&&settings?.cancellation&&Object.keys(settings.cancellation).length);
 const paymentReady=Boolean(settings?.asaas_key_ciphertext&&settings?.webhook_verified_at);
 const accessReady=settings?.access_homologated===true;
 const runtimeReady=Boolean(process.env.COWORK_BOOKING_TOKEN_KEY?.length>=32&&Buffer.from(process.env.COWORK_PAYMENT_SECRET_KEY||'','base64').length===32&&/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(process.env.NODUOS_PUBLIC_BASE_URL||''));
 return {scheduleReady,paymentReady,accessReady,runtimeReady,salesEnabled:Boolean(settings?.sales_enabled&&scheduleReady&&paymentReady&&accessReady&&runtimeReady)};
}
export async function publicCommercialState(client,site){const row=(await client.query('SELECT * FROM cowork.commercial_settings WHERE context_id=$1',[site.contextId])).rows[0];return commercialReadiness(row);}

export function coworkBookingHandler({query,withTenant,readJson,send,fail,rateLimit,clientIp,requireCapability,enabledModules,audit,sameOrigin,fetchImpl=fetch}){
 const resolve=async slug=>{const site=(await query('SELECT cowork.public_site($1) AS site',[slug])).rows[0]?.site;if(!site)fail(404,'COWORK_NOT_FOUND','Página indisponível.');return site;};
 async function configuration(client,site){const row=(await client.query('SELECT * FROM cowork.commercial_settings WHERE context_id=$1',[site.contextId])).rows[0];if(!row)failBooking('A venda automática ainda não foi configurada.',409);return row;}
 function selection(site,row,input){
  if(!input||typeof input!=='object')failBooking('Seleção inválida.');
  const readiness=commercialReadiness(row);if(!readiness.salesEnabled)failBooking('A reserva online ainda não está disponível. Envie uma solicitação.',409,'COWORK_REQUEST_ONLY');
  if(!['hour','half','full'].includes(input.mode))failBooking('Modalidade indisponível.');
  const type=site.config.types.find(item=>item.id===input.typeId&&item.active&&Number.isSafeInteger(item.prices?.[input.mode]));if(!type)failBooking('Modalidade indisponível.');
  if(!Number.isInteger(input.version)||input.version!==site.version)failBooking('O catálogo mudou. Atualize a página.',409,'COWORK_VERSION');
  const schedule=validateSchedule(row.schedule),period=bookingPeriod(schedule,input);const price=type.prices[input.mode]*(input.mode==='hour'?input.hours:1);
  return {type,schedule,period,price};
 }
 async function availability(client,site,row,input){
  const chosen=selection(site,row,input),{period,schedule}=chosen;
  await client.query("UPDATE cowork.bookings SET status='expired',updated_at=now() WHERE context_id=$1 AND status IN ('held','checkout_pending') AND hold_expires_at<=now() AND payment_status<>'paid'",[site.contextId]);
  const buffer=schedule.bufferMinutes*60000,blocked=interval(new Date(period.startAt.getTime()-buffer),new Date(period.endAt.getTime()+buffer));
  const rooms=await client.query(`SELECT r.id,r.name FROM cowork.rooms r WHERE r.context_id=$1 AND r.type_id=$2 AND r.status='active'
   AND NOT EXISTS(SELECT 1 FROM cowork.room_blocks b WHERE b.room_id=r.id AND b.context_id=r.context_id AND b.day=$3 AND b.cancelled_at IS NULL AND b.start_minute<$5 AND b.end_minute>$4)
   AND NOT EXISTS(SELECT 1 FROM cowork.bookings x WHERE x.room_id=r.id AND x.status IN ('held','checkout_pending','confirmed') AND x.blocked_period && $6::tstzrange)
   ORDER BY r.name`,[site.contextId,chosen.type.id,input.date,period.startMinute,period.endMinute,blocked]);
  return {...chosen,blocked,rooms:rooms.rows};
 }
 const siteStatus=async site=>withTenant(scopeFor(site),c=>publicCommercialState(c,site));
 async function publicRoute(req,res,url,cid){
  const webhook=url.pathname.match(/^\/v1\/public\/cowork-webhooks\/asaas\/([0-9a-f-]{36})$/);
  if(webhook&&req.method==='POST'){
   const target=(await query('SELECT * FROM cowork.webhook_scope($1)',[webhook[1]])).rows[0];if(!target||!equalHash(target.webhook_hash,req.headers['asaas-access-token']))fail(401,'WEBHOOK_DENIED','Webhook não autorizado.');
   const body=await readJson(req);if(typeof body.id!=='string'||body.id.length>120||typeof body.event!=='string'||body.event.length>80)failBooking('Evento inválido.');
   await withTenant({tenantId:target.tenant_id,contextId:target.context_id,userId:''},async c=>{
    await c.query('UPDATE cowork.commercial_settings SET webhook_verified_at=coalesce(webhook_verified_at,now()) WHERE context_id=$1',[target.context_id]);
    await c.query('INSERT INTO cowork.payment_events(id,tenant_id,context_id,booking_id,event_name,payload) VALUES($1,$2,$3,NULL,$4,$5) ON CONFLICT(id) DO NOTHING',[body.id,target.tenant_id,target.context_id,body.event,JSON.stringify(body)]);
   });send(res,200,{received:true},cid);return true;
  }
  const checkout=url.pathname.match(/^\/v1\/public\/cowork\/([a-z0-9-]{3,64})\/bookings\/([0-9a-f-]{36})\/checkout$/);
  if(checkout&&req.method==='POST'){
   if(req.headers['x-noduos-csrf']!=='1')fail(403,'CSRF_REJECTED','Requisição rejeitada.');rateLimit('cowork-checkout:'+clientIp(req),8,600000);
   const site=await resolve(checkout[1]),scope=scopeFor(site),token=req.headers['x-cowork-booking-token'];
   const claimed=await withTenant(scope,async c=>{
    const booking=(await c.query('SELECT * FROM cowork.bookings WHERE id=$1 AND context_id=$2 FOR UPDATE',[checkout[2],site.contextId])).rows[0];
    if(!booking||!equalHash(booking.public_token_hash,token))fail(404,'BOOKING_NOT_FOUND','Reserva não encontrada.');
    if(booking.checkout_id&&booking.checkout_url)return {replayed:true,url:booking.checkout_url};
    if(booking.status==='checkout_pending')return {pending:true};
    if(booking.status!=='held'||new Date(booking.hold_expires_at)<=new Date())failBooking('A retenção expirou. Escolha novamente o horário.',409,'COWORK_HOLD_EXPIRED');
    const settings=await configuration(c,site);if(!commercialReadiness(settings).salesEnabled)failBooking('Reserva online indisponível.',409);
    await c.query("UPDATE cowork.bookings SET status='checkout_pending',payment_status='pending',updated_at=now() WHERE id=$1",[booking.id]);
    return {booking,settings};
   });
   if(claimed.replayed){send(res,200,{checkoutUrl:claimed.url},cid);return true;}
   if(claimed.pending){send(res,202,{status:'checkout_pending'},cid);return true;}
   const base=process.env.NODUOS_PUBLIC_BASE_URL||'';if(!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(base))failBooking('Endereço público do NodeOS não configurado.',503);
   const provider=claimed.settings.asaas_environment==='production'?'https://api.asaas.com':'https://api-sandbox.asaas.com';
   const returnUrl=`${base}/cowork/${site.slug}?reserva=${claimed.booking.id}`;
   const type=site.config.types.find(item=>item.id===claimed.booking.type_id);
   const payload={billingTypes:['PIX','CREDIT_CARD'],chargeTypes:['DETACHED'],minutesToExpire:15,externalReference:claimed.booking.id,callback:{successUrl:returnUrl,cancelUrl:returnUrl,expiredUrl:returnUrl},items:[{name:`${type?.name||'Sala'} · ${claimed.booking.mode}`,description:'Reserva de sala no cowork',quantity:1,value:claimed.booking.quoted_cents/100}]};
   let created;
   try{
    const response=await fetchImpl(`${provider}/v3/checkouts`,{method:'POST',headers:{access_token:openSecret(claimed.settings.asaas_key_ciphertext,scopeKey(scope)),'Content-Type':'application/json','User-Agent':'NodeOS/1.0'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Object.assign(new Error('Checkout recusado pelo provedor.'),{code:'ASAAS_CHECKOUT_REJECTED'});
    created=await response.json();if(typeof created.id!=='string'||created.id.length>150)throw new Error('Resposta de checkout inválida.');
   }catch(error){
    await withTenant(scope,c=>c.query("UPDATE cowork.bookings SET payment_status='review',updated_at=now() WHERE id=$1 AND status='checkout_pending'",[claimed.booking.id]));
    failBooking('Não foi possível confirmar a criação do checkout. A operação foi colocada em análise para evitar cobrança duplicada.',503,'COWORK_PAYMENT_REVIEW');
   }
   const checkoutUrl=`${claimed.settings.asaas_environment==='production'?'https://asaas.com':'https://sandbox.asaas.com'}/checkoutSession/show?id=${encodeURIComponent(created.id)}`;
   await withTenant(scope,async c=>{await c.query("UPDATE cowork.bookings SET checkout_id=$1,checkout_url=$2,updated_at=now() WHERE id=$3 AND status='checkout_pending'",[created.id,checkoutUrl,claimed.booking.id]);});
   send(res,200,{checkoutUrl,status:'checkout_pending'},cid);return true;
  }
  const m=url.pathname.match(/^\/v1\/public\/cowork\/([a-z0-9-]{3,64})\/(availability|bookings)(?:\/([0-9a-f-]{36}))?$/);if(!m)return false;
  const site=await resolve(m[1]);const scope=scopeFor(site);
  if(m[2]==='availability'&&req.method==='POST'){
   if(req.headers['x-noduos-csrf']!=='1')fail(403,'CSRF_REJECTED','Requisição rejeitada.');rateLimit('cowork-availability:'+clientIp(req),60,600000);
   const input=await readJson(req),result=await withTenant(scope,async c=>availability(c,site,await configuration(c,site),input));
   send(res,200,{available:result.rooms.length,period:{start:result.period.startAt,end:result.period.endAt,label:result.period.label},totalCents:result.price},cid);return true;
  }
  if(m[2]==='bookings'&&req.method==='POST'&&!m[3]){
   if(req.headers['x-noduos-csrf']!=='1')fail(403,'CSRF_REJECTED','Requisição rejeitada.');rateLimit('cowork-booking:'+clientIp(req),8,600000);
   const input=await readJson(req),key=req.headers['idempotency-key'];if(!uuid(key))failBooking('Identificador da reserva inválido.');
   const contact={name:String(input.name||'').trim(),email:String(input.email||'').trim().toLowerCase(),phone:String(input.phone||'').trim()};
   if(contact.name.length<2||contact.name.length>120||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)||contact.email.length>254||!/^[+\d()\s-]{10,30}$/.test(contact.phone)||input.acknowledged!==true)failBooking('Confira os dados de contato e o aviso de privacidade.');
   const fingerprint=hash(JSON.stringify({typeId:input.typeId,mode:input.mode,date:input.date,time:input.time,hours:input.hours,shiftId:input.shiftId,version:input.version,contact}));
   const result=await withTenant(scope,async c=>{
    const existing=(await c.query('SELECT b.*,r.name AS room_name,lower(b.period) AS starts_at,upper(b.period) AS ends_at FROM cowork.bookings b JOIN cowork.rooms r ON r.id=b.room_id WHERE b.context_id=$1 AND b.idempotency_key=$2',[site.contextId,key])).rows[0];
    if(existing){if(existing.fingerprint!==fingerprint)failBooking('Esta operação já foi usada com outros dados.',409);return {booking:existing,replayed:true};}
    await c.query("UPDATE cowork.bookings SET status='expired',updated_at=now() WHERE context_id=$1 AND status IN ('held','checkout_pending') AND hold_expires_at<=now() AND payment_status<>'paid'",[site.contextId]);
    const locked=(await c.query('SELECT version,published,config FROM cowork.sites WHERE context_id=$1 FOR SHARE',[site.contextId])).rows[0];
    if(!locked?.published||locked.version!==site.version)failBooking('Catálogo alterado. Atualize a página.',409);
    const available=await availability(c,site,await configuration(c,site),input);
    for(const candidate of available.rooms){
     const room=(await c.query('SELECT id,name FROM cowork.rooms WHERE id=$1 AND context_id=$2 AND status=\'active\' FOR UPDATE SKIP LOCKED',[candidate.id,site.contextId])).rows[0];if(!room)continue;
     const id=randomUUID(),token=accessToken(id,key);
     const race=await c.query(`SELECT 1 FROM cowork.bookings x WHERE x.room_id=$1 AND x.status IN ('held','checkout_pending','confirmed') AND x.blocked_period && $2::tstzrange LIMIT 1`,[room.id,available.blocked]);if(race.rowCount)continue;
     const inserted=(await c.query(`INSERT INTO cowork.bookings(id,tenant_id,context_id,room_id,type_id,mode,period,blocked_period,quoted_cents,contact_name,contact_email,contact_phone,hold_expires_at,idempotency_key,fingerprint,public_token_hash,site_version)
      VALUES($1,$2,$3,$4,$5,$6,$7::tstzrange,$8::tstzrange,$9,$10,$11,$12,now()+interval '15 minutes',$13,$14,$15,$16)
      RETURNING *,lower(period) AS starts_at,upper(period) AS ends_at`,[id,site.tenantId,site.contextId,room.id,available.type.id,input.mode,interval(available.period.startAt,available.period.endAt),available.blocked,available.price,contact.name,contact.email,contact.phone,key,fingerprint,hash(token),site.version])).rows[0];
      await c.query("INSERT INTO core.audit_log(tenant_id,context_id,action,resource_type,resource_id,correlation_id,metadata) VALUES($1,$2,'cowork.booking.held','CoworkBooking',$3,$4,'{}'::jsonb)",[site.tenantId,site.contextId,id,cid]);
      return {booking:{...inserted,room_name:room.name},replayed:false};
    }
    failBooking('As salas deste tipo foram ocupadas neste período.',409,'COWORK_UNAVAILABLE');
   });
   const token=accessToken(result.booking.id,key);
   send(res,result.replayed?200:201,{...bookingPublic(result.booking),accessToken:token},cid);return true;
  }
  if(m[2]==='bookings'&&m[3]&&req.method==='GET'){
   const token=req.headers['x-cowork-booking-token'];const row=await withTenant(scope,async c=>(await c.query('SELECT b.*,r.name AS room_name,lower(b.period) AS starts_at,upper(b.period) AS ends_at FROM cowork.bookings b JOIN cowork.rooms r ON r.id=b.room_id WHERE b.id=$1 AND b.context_id=$2',[m[3],site.contextId])).rows[0]);
   if(!row||!equalHash(row.public_token_hash,token))fail(404,'BOOKING_NOT_FOUND','Reserva não encontrada.');send(res,200,bookingPublic(row),cid);return true;
  }
  return false;
 }
 async function privateRoute(req,res,url,session,cid){
  if(!url.pathname.startsWith('/v1/cowork/commercial')&&!url.pathname.startsWith('/v1/cowork/bookings'))return false;
  requireCapability(session,'condo.reservations.write');await enabledModules(session,'condo.reservations');if(!['owner','admin'].includes(session.role)||session.user.organizationType!=='coworking')fail(403,'COWORK_SCOPE','Apenas gestores do cowork podem usar esta área.');
  if(url.pathname==='/v1/cowork/commercial'&&req.method==='GET'){
   const row=await withTenant(session,c=>c.query('SELECT * FROM cowork.commercial_settings WHERE context_id=$1',[session.contextId]));const item=row.rows[0];send(res,200,{contextId:session.contextId,schedule:item?.schedule??null,cancellation:item?.cancellation??null,salesEnabled:item?.sales_enabled??false,accessHomologated:item?.access_homologated??false,asaasEnvironment:item?.asaas_environment??null,asaasKeyHint:item?.asaas_key_hint??null,webhookVerified:Boolean(item?.webhook_verified_at),version:item?.version??0,readiness:commercialReadiness(item)},cid);return true;
  }
  if(url.pathname==='/v1/cowork/commercial'&&req.method==='PUT'){
   sameOrigin(req);const body=await readJson(req),schedule=validateSchedule(body.schedule),cancellation=validateCancellation(body.cancellation);
   if(!Number.isInteger(body.version)||typeof body.salesEnabled!=='boolean'||!['sandbox','production'].includes(body.asaasEnvironment))failBooking('Configuração comercial inválida.');
   if(body.asaasApiKey!==undefined&&(typeof body.asaasApiKey!=='string'||body.asaasApiKey.length<20||body.asaasApiKey.length>300))failBooking('Chave Asaas inválida.');
   const webhookToken=body.asaasApiKey?randomBytes(32).toString('base64url'):null;
   await withTenant(session,async c=>{
    const old=(await c.query('SELECT * FROM cowork.commercial_settings WHERE context_id=$1 FOR UPDATE',[session.contextId])).rows[0];if((old?.version??0)!==body.version)failBooking('Configuração alterada. Recarregue antes de salvar.',409);
    const encrypted=body.asaasApiKey?sealSecret(body.asaasApiKey,scopeKey(session)):old?.asaas_key_ciphertext??null;
    const webhookHash=webhookToken?hash(webhookToken):old?.asaas_webhook_hash??null;
    const webhookVerified=webhookToken?null:old?.webhook_verified_at??null;
    if(body.salesEnabled&&(!encrypted||!webhookVerified||!old?.access_homologated||!commercialReadiness({...old,asaas_key_ciphertext:encrypted,webhook_verified_at:webhookVerified}).runtimeReady))failBooking('Conclua pagamento, webhook, configuração do servidor e homologação do acesso antes de ativar vendas.',409,'COWORK_NOT_READY');
    if(old)await c.query('UPDATE cowork.commercial_settings SET schedule=$1,cancellation=$2,sales_enabled=$3,asaas_environment=$4,asaas_key_ciphertext=$5,asaas_webhook_hash=$6,asaas_key_hint=$7,webhook_verified_at=$8,version=version+1,updated_at=now() WHERE context_id=$9',[JSON.stringify(schedule),JSON.stringify(cancellation),body.salesEnabled,body.asaasEnvironment,JSON.stringify(encrypted),webhookHash,body.asaasApiKey?body.asaasApiKey.slice(-4):old.asaas_key_hint,webhookVerified,session.contextId]);
    else await c.query('INSERT INTO cowork.commercial_settings(context_id,tenant_id,schedule,cancellation,sales_enabled,asaas_environment,asaas_key_ciphertext,asaas_webhook_hash,asaas_key_hint) VALUES($1,$2,$3,$4,false,$5,$6,$7,$8)',[session.contextId,session.tenantId,JSON.stringify(schedule),JSON.stringify(cancellation),body.asaasEnvironment,JSON.stringify(encrypted),webhookHash,body.asaasApiKey?.slice(-4)||null]);
    await audit(c,session,'cowork.commercial.updated','CoworkCommercial',session.contextId,cid,{salesEnabled:body.salesEnabled,rotatedKey:Boolean(webhookToken)});
   });send(res,200,{saved:true,webhookToken,webhookPath:`/api/v1/public/cowork-webhooks/asaas/${session.contextId}`},cid);return true;
  }
  if(url.pathname==='/v1/cowork/bookings'&&req.method==='GET'){
   const rows=await withTenant(session,c=>c.query('SELECT b.id,b.status,b.payment_status,b.access_status,b.contact_name,b.contact_email,b.contact_phone,b.mode,b.quoted_cents,b.hold_expires_at,b.checkout_id,b.created_at,lower(b.period) AS starts_at,upper(b.period) AS ends_at,r.name AS room_name FROM cowork.bookings b JOIN cowork.rooms r ON r.id=b.room_id WHERE b.context_id=$1 ORDER BY b.created_at DESC LIMIT 200',[session.contextId]));send(res,200,{items:rows.rows},cid);return true;
  }
  return false;
 }
 async function processPending(){
  const scopes=(await query('SELECT * FROM cowork.pending_work_scopes($1)',[50])).rows;
  for(const scope of scopes){
   await withTenant({...scope,tenantId:scope.tenant_id,contextId:scope.context_id,userId:''},async c=>{
    await c.query("UPDATE cowork.bookings SET status='expired',updated_at=now() WHERE context_id=$1 AND status IN ('held','checkout_pending') AND hold_expires_at<=now() AND payment_status<>'paid'",[scope.context_id]);
    const events=(await c.query('SELECT * FROM cowork.payment_events WHERE context_id=$1 AND processed_at IS NULL ORDER BY received_at FOR UPDATE SKIP LOCKED LIMIT 20',[scope.context_id])).rows;
    for(const event of events){
     let errorCode=null,bookingId=null;
     const reference=event.payload?.checkout?.externalReference,checkoutId=event.payload?.checkout?.id;
     if(typeof checkoutId!=='string'||!checkoutId||checkoutId.length>150){errorCode='CHECKOUT_ID_INVALID';}
     else {
      // Asaas does not guarantee externalReference in every checkout webhook.
      // Prefer the provider ID we stored; use our reference only for a webhook
      // that arrives before the checkout response has been saved locally.
      const booking=(await c.query('SELECT * FROM cowork.bookings WHERE context_id=$1 AND (checkout_id=$2 OR ($3::uuid IS NOT NULL AND id=$3::uuid)) ORDER BY (checkout_id=$2) DESC LIMIT 1 FOR UPDATE',[scope.context_id,checkoutId,uuid(reference)?reference:null])).rows[0];
      if(!booking){
       await c.query("UPDATE cowork.payment_events SET error_code='CHECKOUT_UNMATCHED' WHERE id=$1 AND context_id=$2",[event.id,scope.context_id]);
       continue;
      }
      if(uuid(reference)&&booking.id!==reference)errorCode='CHECKOUT_REFERENCE_MISMATCH';
      else if(booking.checkout_id&&booking.checkout_id!==checkoutId)errorCode='CHECKOUT_MISMATCH';
      else {
       bookingId=booking.id;
       if(event.event_name==='CHECKOUT_PAID'){
        if(booking.status==='confirmed'&&booking.payment_status==='paid'){} // duplicate event with a different delivery id
        else if(['held','checkout_pending'].includes(booking.status)&&new Date(booking.hold_expires_at)>new Date()){
         await c.query("UPDATE cowork.bookings SET checkout_id=coalesce(checkout_id,$1),status='confirmed',payment_status='paid',access_status='pending',updated_at=now() WHERE id=$2",[checkoutId,booking.id]);
        }else{
         // A late payment must not steal a slot that may have been sold again.
         await c.query('SELECT id FROM cowork.rooms WHERE id=$1 FOR UPDATE',[booking.room_id]);
         const conflict=(await c.query("SELECT 1 FROM cowork.bookings WHERE room_id=$1 AND id<>$2 AND status IN ('held','checkout_pending','confirmed') AND blocked_period && $3::tstzrange LIMIT 1",[booking.room_id,booking.id,booking.blocked_period])).rowCount;
         if(!conflict&&booking.status==='expired')await c.query("UPDATE cowork.bookings SET checkout_id=coalesce(checkout_id,$1),status='confirmed',payment_status='paid',access_status='pending',updated_at=now() WHERE id=$2",[checkoutId,booking.id]);
         else await c.query("UPDATE cowork.bookings SET checkout_id=coalesce(checkout_id,$1),status='payment_review',payment_status='refund_pending',access_status='not_requested',updated_at=now() WHERE id=$2",[checkoutId,booking.id]);
        }
       }else if(event.event_name==='CHECKOUT_CREATED'&&booking.status==='checkout_pending'){
        const checkoutUrl=`${(await configuration(c,{contextId:scope.context_id})).asaas_environment==='production'?'https://asaas.com':'https://sandbox.asaas.com'}/checkoutSession/show?id=${encodeURIComponent(checkoutId)}`;
        await c.query("UPDATE cowork.bookings SET checkout_id=coalesce(checkout_id,$1),checkout_url=coalesce(checkout_url,$2),payment_status='pending',updated_at=now() WHERE id=$3 AND status='checkout_pending' AND (checkout_id IS NULL OR checkout_id=$1)",[checkoutId,checkoutUrl,booking.id]);
       }else if(['CHECKOUT_CANCELED','CHECKOUT_EXPIRED'].includes(event.event_name)&&booking.payment_status!=='paid'){
        await c.query("UPDATE cowork.bookings SET status='expired',payment_status='not_created',updated_at=now() WHERE id=$1 AND status IN ('held','checkout_pending')",[booking.id]);
       }else if(!['CHECKOUT_CREATED','CHECKOUT_CANCELED','CHECKOUT_EXPIRED'].includes(event.event_name))errorCode='EVENT_UNSUPPORTED';
      }
     }
     await c.query('UPDATE cowork.payment_events SET booking_id=$1,processed_at=now(),error_code=$2 WHERE id=$3 AND context_id=$4',[bookingId,errorCode,event.id,scope.context_id]);
    }
   });
  }
 }
 return {public:publicRoute,private:privateRoute,siteStatus,processPending};
}
