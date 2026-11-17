import {randomUUID} from 'node:crypto';
const err=(message,status=400)=>{throw Object.assign(new Error(message),{status,code:'COWORK_ROOM'});};
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function dateValid(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;}
export function intersects(a,b,c,d){return a<d&&b>c;}
export function requestInterval(q){if(q.mode==='hour'&&q.time){const [h,m]=q.time.split(':').map(Number);const start=h*60+m,end=start+q.hours*60;if(end>1440)err('O período por hora não pode ultrapassar a meia-noite.');return [start,end];}return [0,1440];}
export async function validateRoom(client,scope,q,roomId){
 if(!uuid(roomId))err('Escolha a sala física.');
 const r=(await client.query('SELECT id,name,type_id,status FROM cowork.rooms WHERE id=$1 AND context_id=$2 FOR SHARE',[roomId,scope.contextId])).rows[0];
 if(!r||r.status!=='active'||r.type_id!==q.typeId)err('Sala indisponível para este tipo. Recarregue a lista.',409);
 const [start,end]=requestInterval(q);
 const blocks=await client.query('SELECT id FROM cowork.room_blocks WHERE room_id=$1 AND context_id=$2 AND day=$3 AND cancelled_at IS NULL AND start_minute<$5 AND end_minute>$4 LIMIT 1',[roomId,scope.contextId,q.date,start,end]);
 if(blocks.rowCount)err('A sala possui bloqueio neste período. Escolha outra sala ou horário.',409);
 return {roomId:r.id,roomName:r.name};
}
export async function listPublicRooms(client,scope,typeId,date){
 if(!uuid(typeId)||!dateValid(date))err('Tipo ou data inválidos.');
 const rows=await client.query(`SELECT r.id,r.name,coalesce(jsonb_agg(jsonb_build_object('start',b.start_minute,'end',b.end_minute)) FILTER(WHERE b.id IS NOT NULL),'[]') AS blocks FROM cowork.rooms r LEFT JOIN cowork.room_blocks b ON b.room_id=r.id AND b.context_id=r.context_id AND b.day=$3 AND b.cancelled_at IS NULL WHERE r.context_id=$1 AND r.type_id=$2 AND r.status='active' GROUP BY r.id ORDER BY r.name`,[scope.contextId,typeId,date]);return rows.rows;
}
export async function roomManagement(req,res,url,session,cid,tools){
 const {withTenant,readJson,send,audit}=tools;
 if(!url.pathname.startsWith('/v1/cowork/rooms'))return false;
 const target=url.pathname.match(/^\/v1\/cowork\/rooms\/([0-9a-f-]{36})(?:\/(blocks)(?:\/([0-9a-f-]{36}))?)?$/);
 if(req.method==='GET'&&url.pathname==='/v1/cowork/rooms'){
  const data=await withTenant(session,async c=>({items:(await c.query('SELECT id,type_id,name,status,version FROM cowork.rooms WHERE context_id=$1 ORDER BY name',[session.contextId])).rows,blocks:(await c.query("SELECT id,room_id,day::text,start_minute,end_minute,reason FROM cowork.room_blocks WHERE context_id=$1 AND cancelled_at IS NULL AND day>=(now() AT TIME ZONE 'America/Sao_Paulo')::date ORDER BY day,start_minute LIMIT 500",[session.contextId])).rows}));send(res,200,data,cid);return true;
 }
 const body=await readJson(req);
 if(req.method==='POST'&&url.pathname==='/v1/cowork/rooms'){
  if(!uuid(body.typeId)||!uuid(body.spaceId))err('Escolha uma sala da estrutura definida pelo parceiro.');
  await withTenant(session,async c=>{const s=(await c.query('SELECT config FROM cowork.sites WHERE context_id=$1 FOR SHARE',[session.contextId])).rows[0];if(!s?.config.types.some(t=>t.id===body.typeId))err('Salve o tipo no catálogo antes de criar salas.');const space=(await c.query("SELECT s.id,s.name FROM ops.spaces s JOIN community.locations l ON l.id=s.id AND l.tenant_id=s.tenant_id AND l.context_id=s.context_id WHERE s.id=$1 AND s.tenant_id=$2 AND s.context_id=$3 AND s.status='active' AND l.kind='room'",[body.spaceId,session.tenantId,session.contextId])).rows[0];if(!space)err('Sala indisponível. Solicite a configuração ao parceiro.',403);const id=space.id;try{await c.query('INSERT INTO cowork.rooms(id,tenant_id,context_id,type_id,name) VALUES($1,$2,$3,$4,$5)',[id,session.tenantId,session.contextId,body.typeId,space.name]);}catch(e){if(e.code==='23505')err('Já existe uma sala com esse nome.',409);throw e;}await audit(c,session,'cowork.room.created','CoworkRoom',id,cid);});send(res,201,{saved:true},cid);return true;
 }
 if(!target)err('Recurso de sala não encontrado.',404);
 if(req.method==='PATCH'&&!target[2]){
  if(!['active','maintenance','inactive'].includes(body.status)||!Number.isInteger(body.version)||typeof body.name!=='string'||!body.name.trim()||body.name.length>80)err('Confira nome e situação da sala.');
  await withTenant(session,async c=>{const current=(await c.query('SELECT name FROM cowork.rooms WHERE id=$1 AND context_id=$2',[target[1],session.contextId])).rows[0];if(current&&current.name!==body.name.trim())err('O nome da sala é definido pelo parceiro responsável.',403);let r;try{r=await c.query('UPDATE cowork.rooms SET name=$1,status=$2,version=version+1 WHERE id=$3 AND context_id=$4 AND version=$5 RETURNING id',[body.name.trim(),body.status,target[1],session.contextId,body.version]);}catch(e){if(e.code==='23505')err('Nome de sala já utilizado.',409);throw e;}if(!r.rowCount)err('Sala alterada ou não encontrada. Atualize a lista.',409);await audit(c,session,'cowork.room.updated','CoworkRoom',target[1],cid,{status:body.status});});send(res,200,{saved:true},cid);return true;
 }
 if(target[2]&&req.method==='POST'&&!target[3]){
  if(!dateValid(body.day)||!Number.isInteger(body.startMinute)||!Number.isInteger(body.endMinute)||body.startMinute<0||body.endMinute>1440||body.startMinute>=body.endMinute||typeof body.reason!=='string'||body.reason.length>300)err('Data e intervalo de bloqueio inválidos.');
  await withTenant(session,async c=>{const r=await c.query('SELECT id FROM cowork.rooms WHERE id=$1 AND context_id=$2 FOR UPDATE',[target[1],session.contextId]);if(!r.rowCount)err('Sala não encontrada.',404);const conflicts=await c.query("SELECT 1 FROM cowork.bookings WHERE room_id=$1 AND context_id=$2 AND status='confirmed' AND (lower(period) AT TIME ZONE 'America/Sao_Paulo')::date=$3 AND extract(hour FROM lower(period) AT TIME ZONE 'America/Sao_Paulo')::int*60+extract(minute FROM lower(period) AT TIME ZONE 'America/Sao_Paulo')::int<$5 AND extract(hour FROM upper(period) AT TIME ZONE 'America/Sao_Paulo')::int*60+extract(minute FROM upper(period) AT TIME ZONE 'America/Sao_Paulo')::int>$4 LIMIT 1",[target[1],session.contextId,body.day,body.startMinute,body.endMinute]);if(conflicts.rowCount)err('Há reserva confirmada neste intervalo. Cancele-a pelo fluxo de reserva antes de bloquear a sala.',409);const id=randomUUID();await c.query('INSERT INTO cowork.room_blocks(id,tenant_id,context_id,room_id,day,start_minute,end_minute,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,session.tenantId,session.contextId,target[1],body.day,body.startMinute,body.endMinute,body.reason.trim()]);await audit(c,session,'cowork.room.blocked','CoworkRoomBlock',id,cid);});send(res,201,{saved:true},cid);return true;
 }
 if(target[3]&&req.method==='DELETE'){
  await withTenant(session,async c=>{await c.query('SELECT id FROM cowork.rooms WHERE id=$1 AND context_id=$2 FOR UPDATE',[target[1],session.contextId]);const r=await c.query('UPDATE cowork.room_blocks SET cancelled_at=now() WHERE id=$1 AND room_id=$2 AND context_id=$3 AND cancelled_at IS NULL RETURNING id',[target[3],target[1],session.contextId]);if(!r.rowCount)err('Bloqueio não encontrado.',404);await audit(c,session,'cowork.room.unblocked','CoworkRoomBlock',target[3],cid);});send(res,200,{saved:true},cid);return true;
 }
 err('Método não permitido.',405);
}
