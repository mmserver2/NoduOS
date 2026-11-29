import {randomUUID} from 'node:crypto';

export function validPushSubscription(input) {
 try {
  if(!input || typeof input.endpoint!=='string' || input.endpoint.length>2048 || !input.keys || typeof input.keys.p256dh!=='string' || typeof input.keys.auth!=='string') return false;
  const endpoint=new URL(input.endpoint), host=endpoint.hostname.toLowerCase();
  const allowed=host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host==='push.services.mozilla.com'||host.endsWith('.push.apple.com');
  return allowed && endpoint.protocol==='https:' && !endpoint.username && !endpoint.password && (!endpoint.port||endpoint.port==='443') && /^[A-Za-z0-9_-]{80,100}$/.test(input.keys.p256dh) && /^[A-Za-z0-9_-]{20,30}$/.test(input.keys.auth);
 } catch {return false;}
}

export async function storeAlert(client, scope, alert) {
  await client.query(`INSERT INTO ops.notifications(id,tenant_id,context_id,source_key,category,severity,title,detail,target_type,target_id,occurred_at,condominium_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(tenant_id,context_id,source_key) DO NOTHING`,
    [randomUUID(),scope.tenantId,scope.contextId,alert.sourceKey,alert.type,alert.severity,alert.title,alert.detail||'',alert.targetType,alert.targetId||null,alert.occurredAt||new Date(),alert.condominiumId||null]);
}

export function createNotificationsHandler({withTenant,send,fail,sameOrigin,audit,readJson,publicPushKey,requireCapability,enabledModules}) {
 return async function notificationsHandler(req,res,url,session,correlationId) {
  if(!url.pathname.startsWith('/v1/notifications'))return false;
  requireCapability(session,'condo.notifications.read');
  await enabledModules(session,'condo.notifications');
  if(url.pathname==='/v1/notifications/devices/status'){
   if(!['owner','admin','operator','viewer'].includes(session.role))fail(403,'NOTIFICATIONS_DENIED','Notificações indisponíveis para esta conta.');
   if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   sameOrigin(req);const body=await readJson(req);if(!validPushSubscription(body))fail(400,'VALIDATION_ERROR','Inscrição do aparelho inválida.');
   const result=await withTenant(session,c=>c.query('SELECT 1 FROM ops.notification_devices WHERE tenant_id=$1 AND context_id=$2 AND user_id=$3 AND session_id=$4 AND endpoint=$5 AND revoked_at IS NULL',[session.tenantId,session.contextId,session.userId,session.sessionId,body.endpoint]));
   send(res,200,{registered:result.rowCount===1},correlationId);return true;
  }
  if(url.pathname==='/v1/notifications/devices'){
   if(!['owner','admin','operator','viewer'].includes(session.role)) fail(403,'NOTIFICATIONS_DENIED','Notificações indisponíveis para esta conta.');
   if(req.method==='POST'){
    sameOrigin(req);const body=await readJson(req);if(!validPushSubscription(body))fail(400,'VALIDATION_ERROR','Inscrição do aparelho inválida.');
    try{await withTenant(session,async c=>{
     await c.query(`INSERT INTO ops.notification_devices(id,tenant_id,context_id,user_id,session_id,endpoint,p256dh,auth) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT(tenant_id,context_id,user_id,session_id,endpoint) DO UPDATE SET p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,created_at=CASE WHEN ops.notification_devices.revoked_at IS NOT NULL THEN now() ELSE ops.notification_devices.created_at END,revoked_at=NULL`,[randomUUID(),session.tenantId,session.contextId,session.userId,session.sessionId,body.endpoint,body.keys.p256dh,body.keys.auth]);
     await audit(c,session,'notification.device.registered','NotificationDevice',session.userId,correlationId);
    });}catch(error){if(error.code==='23505'||error.code==='42501')fail(409,'DEVICE_IN_USE','Este aparelho já está associado a outro acesso. Desative as notificações no acesso anterior.');throw error;}
    send(res,200,{ok:true},correlationId);return true;
   }
   if(req.method==='DELETE'){
    sameOrigin(req);const body=await readJson(req);if(!validPushSubscription(body))fail(400,'VALIDATION_ERROR','Inscrição do aparelho inválida.');
    await withTenant(session,async c=>{await c.query('UPDATE ops.notification_devices SET revoked_at=now() WHERE tenant_id=$1 AND context_id=$2 AND user_id=$3 AND session_id=$4 AND endpoint=$5',[session.tenantId,session.contextId,session.userId,session.sessionId,body.endpoint]);await audit(c,session,'notification.device.revoked','NotificationDevice',session.userId,correlationId);});
    send(res,200,{ok:true},correlationId);return true;
   }
   fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  }
  if(url.pathname==='/v1/notifications/preferences'){
   if(!['owner','admin','operator','viewer'].includes(session.role)) fail(403,'NOTIFICATIONS_DENIED','Notificações indisponíveis para esta conta.');
   if(req.method==='GET'){
    const result=await withTenant(session,c=>c.query('SELECT panel_enabled,push_enabled,include_critical_descendants,categories FROM ops.notification_preferences WHERE tenant_id=$1 AND context_id=$2 AND user_id=$3',[session.tenantId,session.contextId,session.userId]));
    send(res,200,{preferences:result.rows[0]||{panel_enabled:true,push_enabled:true,include_critical_descendants:false,categories:{}},pushPublicKey:publicPushKey||null},correlationId);return true;
   }
   if(req.method==='PUT'){
    sameOrigin(req);const body=await readJson(req);
    if(typeof body.panelEnabled!=='boolean'||typeof body.pushEnabled!=='boolean'||typeof body.includeCriticalDescendants!=='boolean'||!body.categories||typeof body.categories!=='object'||Array.isArray(body.categories))fail(400,'VALIDATION_ERROR','Preferências inválidas.');
    const categories={};for(const [key,value] of Object.entries(body.categories)){if(!/^(parking|video|infrastructure)$/.test(key)||typeof value!=='boolean')fail(400,'VALIDATION_ERROR','Categoria inválida.');categories[key]=value;}
    await withTenant(session,async c=>{await c.query(`INSERT INTO ops.notification_preferences(tenant_id,context_id,user_id,panel_enabled,push_enabled,include_critical_descendants,categories) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)
      ON CONFLICT(tenant_id,context_id,user_id) DO UPDATE SET panel_enabled=EXCLUDED.panel_enabled,push_enabled=EXCLUDED.push_enabled,include_critical_descendants=EXCLUDED.include_critical_descendants,categories=EXCLUDED.categories`,[session.tenantId,session.contextId,session.userId,body.panelEnabled,body.pushEnabled,body.includeCriticalDescendants,JSON.stringify(categories)]);await audit(c,session,'notification.preferences.updated','NotificationPreferences',session.userId,correlationId);});
    send(res,200,{ok:true},correlationId);return true;
   }
   fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  }
  const match=url.pathname.match(/^\/v1\/notifications(?:\/([0-9a-f-]{36})\/(read))?$/i);
  if(!match) return false;
  if(!['owner','admin','operator','viewer'].includes(session.role)) fail(403,'NOTIFICATIONS_DENIED','Notificações indisponíveis para esta conta.');
  if(req.method==='GET'&&!match[1]){
   const before=url.searchParams.get('before'),beforeId=url.searchParams.get('beforeId');
   if((before||beforeId)&&(!before||!beforeId||Number.isNaN(Date.parse(before))||!/^[0-9a-f-]{36}$/i.test(beforeId)))fail(400,'VALIDATION_ERROR','Página inválida.');
   const result=await withTenant(session,c=>c.query(`SELECT n.id,n.category,n.severity,n.title,n.detail,n.target_type,n.target_id,n.condominium_id,n.occurred_at,n.created_at,to_char(n.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,r.read_at
    FROM ops.notifications n LEFT JOIN ops.notification_receipts r ON r.notification_id=n.id AND r.tenant_id=n.tenant_id AND r.context_id=n.context_id AND r.user_id=$3
    WHERE n.tenant_id=$1 AND n.context_id=$2 AND ($4::timestamptz IS NULL OR (n.created_at,n.id)<($4::timestamptz,$5::uuid)) ORDER BY n.created_at DESC,n.id DESC LIMIT 50`,[session.tenantId,session.contextId,session.userId,before||null,beforeId||null]));
   if(session.user&&session.user.contextKind==='partner'){
    const kids=(await withTenant(session,c=>c.query('SELECT core.partner_notifications($1,$2,50) AS items',[before||null,beforeId||null]))).rows[0].items;
    const merged=[...result.rows,...kids].sort((a,b)=>a.cursor_at<b.cursor_at?1:a.cursor_at>b.cursor_at?-1:a.id<b.id?1:a.id>b.id?-1:0);
    send(res,200,{items:merged.slice(0,50),hasMore:merged.length>50||result.rows.length===50||kids.length===50},correlationId);return true;
   }
   send(res,200,{items:result.rows,hasMore:result.rows.length===50},correlationId);return true;
  }
  if(req.method==='POST'&&match[1]){
   sameOrigin(req);
   if(session.user&&session.user.contextKind==='partner'){
    const handled=await withTenant(session,async c=>{const ok=(await c.query('SELECT core.partner_notification_read($1) AS ok',[match[1]])).rows[0].ok;if(ok)await audit(c,session,'notification.read','Notification',match[1],correlationId);return ok;});
    if(handled){send(res,200,{ok:true},correlationId);return true;}
   }
   await withTenant(session,async c=>{
    const result=await c.query(`INSERT INTO ops.notification_receipts(tenant_id,context_id,user_id,notification_id)
     SELECT tenant_id,context_id,$3,id FROM ops.notifications WHERE tenant_id=$1 AND context_id=$2 AND id=$4 ON CONFLICT DO NOTHING RETURNING notification_id`,[session.tenantId,session.contextId,session.userId,match[1]]);
    if(!result.rowCount){const existing=await c.query('SELECT id FROM ops.notifications WHERE tenant_id=$1 AND context_id=$2 AND id=$3',[session.tenantId,session.contextId,match[1]]);if(!existing.rowCount)fail(404,'NOT_FOUND','Notificação não encontrada.');}
    if(result.rowCount)await audit(c,session,'notification.read','Notification',match[1],correlationId);
   });send(res,200,{ok:true},correlationId);return true;
  }
  fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
 };
}
