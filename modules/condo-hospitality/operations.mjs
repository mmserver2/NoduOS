import {normalizeTaskPhoto,sendTaskPhoto} from './task-photos.mjs';
import {createHash} from 'node:crypto';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const email=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean=(input,name,max=120,required=true)=>{
 if(input==null||input===''){if(required)throw Object.assign(new Error(`${name} é obrigatório.`),{status:400,code:'VALIDATION_ERROR'});return null;}
 if(typeof input!=='string'||!input.trim()||input.trim().length>max)throw Object.assign(new Error(`${name} inválido.`),{status:400,code:'VALIDATION_ERROR'});
 return input.trim();
};
const validId=(input,fail,name='Identificador')=>{if(typeof input!=='string'||!uuid.test(input))fail(400,'VALIDATION_ERROR',`${name} inválido.`);return input;};
const money=(input,fail,name)=>{const n=Number(input);if(!Number.isSafeInteger(n)||n<0||n>999999999999)fail(400,'VALIDATION_ERROR',`${name} inválido.`);return n;};
const date=(input,fail,name)=>{const d=new Date(input);if(!Number.isFinite(d.getTime()))fail(400,'VALIDATION_ERROR',`${name} inválida.`);return d.toISOString();};
const writeRoles=['owner','admin'];
function requireRole(session,roles,fail){if(session.user.organizationType!=='hospitality_flat'||!roles.includes(session.role))fail(403,'FLAT_SCOPE_DENIED','Esta ação não está disponível para este perfil.');}
async function agencyIds(c,s,role){if(writeRoles.includes(s.role))return null;return (await c.query('SELECT agency_id FROM flat.agency_users WHERE tenant_id=$1 AND context_id=$2 AND user_id=$3 AND status=\'active\' AND role=$4',[s.tenantId,s.contextId,s.userId,role])).rows.map(row=>row.agency_id);}
async function event(c,s,stayId,action,reason){await c.query('INSERT INTO flat.stay_events(id,tenant_id,context_id,stay_id,action,reason,actor_id) VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6)',[s.tenantId,s.contextId,stayId,action,reason||null,s.userId]);}
function mapDb(error,fail){if(error.code==='42501')fail(403,'FLAT_SCOPE_DENIED','Você não tem permissão para esta operação.');if(error.code==='23P01')fail(409,'ASSIGNMENT_OVERLAP','Esta unidade já tem uma administradora nesse período.');if(error.code==='23505')fail(409,'ALREADY_EXISTS','Este cadastro já existe.');if(error.code==='23503')fail(409,'REFERENCE_CHANGED','O vínculo foi alterado. Atualize a tela.');if(error.code==='23514'||error.code==='22023')fail(400,'VALIDATION_ERROR','Confira os dados informados.');throw error;}

export const flatOperationsRoutes=new Set(['GET /v1/flat/operations','POST /v1/flat/agencies','POST /v1/flat/assignments/transfer','POST /v1/flat/operations/units','POST /v1/flat/operations/stays','POST /v1/flat/tasks']);
export function allowsFlatOperationsRequest(method,path){return flatOperationsRoutes.has(`${method} ${path}`)||/^(GET|PATCH) \/v1\/flat\/operations\/stays\/[0-9a-f-]{36}$/i.test(`${method} ${path}`)||/^(POST) \/v1\/flat\/operations\/stays\/[0-9a-f-]{36}\/actions$/i.test(`${method} ${path}`)||/^(PUT) \/v1\/flat\/operations\/stays\/[0-9a-f-]{36}\/finance$/i.test(`${method} ${path}`)||/^(PATCH) \/v1\/flat\/tasks\/[0-9a-f-]{36}$/i.test(`${method} ${path}`)||/^(GET|POST) \/v1\/flat\/tasks\/[0-9a-f-]{36}\/photos\/[1-4]$/i.test(`${method} ${path}`)||/^(PATCH) \/v1\/flat\/units\/[0-9a-f-]{36}$/i.test(`${method} ${path}`)||/^(PATCH|DELETE) \/v1\/flat\/agencies\/[0-9a-f-]{36}$/i.test(`${method} ${path}`)||/^(POST) \/v1\/flat\/agencies\/[0-9a-f-]{36}\/invitations$/i.test(`${method} ${path}`)||/^(DELETE) \/v1\/flat\/invitations\/[0-9a-f-]{36}$/i.test(`${method} ${path}`)||/^(PATCH) \/v1\/flat\/agencies\/[0-9a-f-]{36}\/users\/[0-9a-f-]{36}$/i.test(`${method} ${path}`);}

export function flatOperations(d){
 const {query,withTenant,readJson,send,fail,randomUUID,audit,enabledModules,token,tokenHash,hashPassword,verifyPassword,sameOrigin,rateLimit,clientIp}=d;
 const scoped=async(s,work)=>{await enabledModules(s,'condo.hospitality');return withTenant(s,work);};
 async function dashboard(s){return scoped(s,async c=>{
  const admin=writeRoles.includes(s.role),reception=s.role==='operator',staff=s.role==='flat_staff';
  const own=await agencyIds(c,s,staff?'staff':'manager');
  const agencies=staff||reception?[]:(await c.query("SELECT id,name,status FROM flat.agencies WHERE tenant_id=$1 AND context_id=$2 AND status='active' AND ($3::boolean OR id=ANY($4::uuid[])) ORDER BY name",[s.tenantId,s.contextId,admin,own||[]])).rows;
  const assignments=staff?[]:(await c.query(`SELECT a.id,a.agency_id,a.unit_id,a.valid_from,a.valid_until,g.name AS agency_name FROM flat.agency_assignments a JOIN flat.agencies g ON g.id=a.agency_id
   WHERE a.tenant_id=$1 AND a.context_id=$2 AND ($3::boolean OR $4::boolean OR a.agency_id=ANY($5::uuid[])) ORDER BY a.valid_from DESC`,[s.tenantId,s.contextId,admin,reception,own||[]])).rows;
  const units=staff?[]:(await c.query(`SELECT u.id,u.code,u.name,u.floor,u.status,u.capacity,u.rules,coalesce(o.readiness,'ready') AS readiness,o.reason AS readiness_reason
   FROM flat.units u LEFT JOIN flat.unit_operations o ON o.unit_id=u.id WHERE u.tenant_id=$1 AND u.context_id=$2
   AND ($3::boolean OR $4::boolean OR EXISTS(SELECT 1 FROM flat.agency_assignments a WHERE a.unit_id=u.id AND a.agency_id=ANY($5::uuid[]) AND (a.valid_until IS NULL OR a.valid_until>now())) OR EXISTS(SELECT 1 FROM flat.stays h WHERE h.unit_id=u.id AND h.agency_id=ANY($5::uuid[]))) ORDER BY u.code`,[s.tenantId,s.contextId,admin,reception,own||[]])).rows;
  const stays=staff?[]:(await c.query(`SELECT s.id,s.unit_id,s.agency_id,u.code AS unit_code,u.name AS unit_name,s.guest_name,(s.document IS NOT NULL) AS has_document,s.contact,
   s.source,s.booking_reference,s.check_in,s.check_out,s.actual_check_in,s.actual_check_out,s.guest_count,s.status,s.portaria_status,s.version,
   count(g.id)::int AS registered_guests,count(g.verified_at)::int AS verified_guests
   FROM flat.stays s JOIN flat.units u ON u.id=s.unit_id LEFT JOIN flat.stay_guests g ON g.stay_id=s.id
   WHERE s.tenant_id=$1 AND s.context_id=$2 AND ($3::boolean OR $4::boolean OR s.agency_id=ANY($5::uuid[]))
   AND (s.check_out>=now()-interval '45 days' OR s.status='checked_in') GROUP BY s.id,u.id ORDER BY s.check_in DESC LIMIT 500`,[s.tenantId,s.contextId,admin,reception,own||[]])).rows;
  const tasks=(await c.query(`SELECT t.id,t.unit_id,u.code AS unit_code,t.agency_id,t.stay_id,t.kind,t.title,t.status,t.assigned_user_id,t.details,t.photo_required,t.review_note,
   (SELECT count(*)::int FROM flat.task_photos p WHERE p.task_id=t.id) AS photo_count,
   (SELECT coalesce(array_agg(p.slot ORDER BY p.slot),'{}'::smallint[]) FROM flat.task_photos p WHERE p.task_id=t.id) AS photo_slots,
   t.created_at,t.updated_at
   FROM flat.tasks t JOIN flat.units u ON u.id=t.unit_id WHERE t.tenant_id=$1 AND t.context_id=$2 AND ($3::boolean OR $4::boolean OR (t.agency_id=ANY($5::uuid[]) AND ($6::boolean IS FALSE OR t.assigned_user_id=$7)))
   AND (t.status NOT IN ('verified','cancelled') OR t.updated_at>now()-interval '14 days') ORDER BY t.created_at DESC LIMIT 300`,[s.tenantId,s.contextId,admin,reception,own||[],staff,s.userId])).rows;
  const team=staff||reception?[]:(await c.query('SELECT * FROM flat.list_team($1::uuid[])',[admin?agencies.map(a=>a.id):own||[]])).rows;
  const invitations=staff||reception?[]:(await c.query('SELECT * FROM flat.list_invitations($1::uuid[])',[admin?agencies.map(a=>a.id):own||[]])).rows;
  const finance=staff||reception?[]:(await c.query(`SELECT f.stay_id,f.agency_id,f.gross_cents,f.fee_cents,f.expense_cents,f.payout_expected_cents,f.payout_recorded_cents,f.status,f.note,f.updated_at
   FROM flat.stay_finance f WHERE f.tenant_id=$1 AND f.context_id=$2 AND ($3::boolean OR f.agency_id=ANY($4::uuid[])) ORDER BY f.updated_at DESC LIMIT 500`,[s.tenantId,s.contextId,admin,own||[]])).rows;
  return {agencies,assignments,units,stays,tasks,team,invitations,finance,role:s.role,now:new Date().toISOString()};
 });}
 async function publicHandler(req,res,url,cid){
  if(url.pathname!=='/v1/flat/activate'||req.method!=='POST')return false;
  sameOrigin(req);rateLimit(`flat-activate:${clientIp(req)}`,5,15*60*1000);
  const b=await readJson(req);
  if(typeof b.token!=='string'||!/^[A-Za-z0-9_-]{64}$/.test(b.token)||typeof b.password!=='string'||b.password.length>128)fail(400,'INVITATION_INVALID','Confira o convite e a senha.');
  const hash=tokenHash(b.token);
  const invitedEmail=(await query('SELECT flat.invitation_email($1) AS email',[hash])).rows[0]?.email;
  if(!invitedEmail)fail(403,'INVITATION_INVALID','Convite expirado, revogado ou já utilizado.');
  const user=(await query('SELECT * FROM core.get_login_user($1)',[invitedEmail])).rows[0];
  let credential=null;
  if(user){if(!(await verifyPassword(b.password,user.password_salt,user.password_hash,user.password_params)))fail(403,'ACCOUNT_VERIFICATION_REQUIRED','Use a senha atual da sua conta NodeOS.');}
  else{if(b.password!==b.confirmation)fail(400,'PASSWORD_CONFIRMATION','Confirme a mesma senha.');credential=await hashPassword(b.password);}
  try{await query('SELECT flat.accept_invitation($1,$2,$3,$4,$5,$6,$7)',[hash,user?.user_id||null,user?.password_hash||null,credential?.salt||null,credential?.hash||null,credential?JSON.stringify(credential.params):null,cid]);}
  catch(error){if(['42501','22023','23505'].includes(error.code))fail(403,'INVITATION_DENIED','Este convite não pode mais ser usado. Solicite outro à administradora.');throw error;}
  send(res,200,{activated:true},cid);return true;
 }
 async function privateHandler(req,res,url,s,cid){
  if(!url.pathname.startsWith('/v1/flat/')||!allowsFlatOperationsRequest(req.method,url.pathname))return false;
  requireRole(s,['owner','admin','operator','unit_manager','flat_staff'],fail);
  if(req.method!=='GET')sameOrigin(req);
  const path=url.pathname;
  if(path==='/v1/flat/operations'&&req.method==='GET'){send(res,200,await dashboard(s),cid);return true;}
  if(path==='/v1/flat/agencies'&&req.method==='POST'){
   requireRole(s,writeRoles,fail);const b=await readJson(req),name=clean(b.name,'Nome');
   const unitIds=Array.isArray(b.unitIds)?b.unitIds:[];
   if(unitIds.length<1||unitIds.length>200||unitIds.some(id=>!uuid.test(id))||new Set(unitIds).size!==unitIds.length)fail(400,'VALIDATION_ERROR','Selecione unidades válidas.');
   try{await scoped(s,async c=>{const id=randomUUID();const count=(await c.query('SELECT count(*)::int AS n FROM flat.units WHERE tenant_id=$1 AND context_id=$2 AND id=ANY($3::uuid[]) AND status=\'active\'',[s.tenantId,s.contextId,unitIds])).rows[0].n;if(count!==unitIds.length)fail(409,'UNIT_UNAVAILABLE','Atualize a lista de unidades.');
    await c.query('INSERT INTO flat.agencies(id,tenant_id,context_id,name,created_by) VALUES($1,$2,$3,$4,$5)',[id,s.tenantId,s.contextId,name,s.userId]);
    for(const unitId of unitIds)await c.query('INSERT INTO flat.agency_assignments(id,tenant_id,context_id,unit_id,agency_id,created_by) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),s.tenantId,s.contextId,unitId,id,s.userId]);
    await audit(c,s,'flat.agency.created','FlatAgency',id,cid,{unitCount:unitIds.length});
   });}catch(error){mapDb(error,fail);}send(res,201,await dashboard(s),cid);return true;
  }
  const agency=path.match(/^\/v1\/flat\/agencies\/([0-9a-f-]{36})$/i);
  if(agency&&req.method==='PATCH'){
   requireRole(s,writeRoles,fail);const b=await readJson(req),name=clean(b.name,'Nome');
   try{await scoped(s,async c=>{const updated=(await c.query("UPDATE flat.agencies SET name=$1 WHERE id=$2 AND tenant_id=$3 AND context_id=$4 AND status='active' RETURNING id",[name,agency[1],s.tenantId,s.contextId])).rows[0];if(!updated)fail(404,'AGENCY_NOT_FOUND','Administradora indisponível.');await audit(c,s,'flat.agency.updated','FlatAgency',agency[1],cid,{name});});}
   catch(error){mapDb(error,fail);}send(res,200,await dashboard(s),cid);return true;
  }
  if(agency&&req.method==='DELETE'){
   requireRole(s,writeRoles,fail);
   const force=url.searchParams.get('force')==='true';
   try{await scoped(s,async c=>{
    const found=(await c.query("SELECT id,name FROM flat.agencies WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND status='active' FOR UPDATE",[agency[1],s.tenantId,s.contextId])).rows[0];
    if(!found)fail(404,'AGENCY_NOT_FOUND','Administradora indisponível.');
    const assignments=(await c.query("SELECT count(*)::int AS count FROM flat.agency_assignments WHERE agency_id=$1 AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now())",[agency[1]])).rows[0].count;
    const futureAssignments=(await c.query("SELECT count(*)::int AS count FROM flat.agency_assignments WHERE agency_id=$1 AND valid_from>now() AND (valid_until IS NULL OR valid_until>now())",[agency[1]])).rows[0].count;
    const stays=(await c.query("SELECT count(*)::int AS count FROM flat.stays WHERE agency_id=$1 AND status IN ('scheduled','checked_in')",[agency[1]])).rows[0].count;
    const tasks=(await c.query("SELECT count(*)::int AS count FROM flat.tasks WHERE agency_id=$1 AND status IN ('open','in_progress','done')",[agency[1]])).rows[0].count;
    if(!force&&assignments)fail(409,'AGENCY_ACTIVE_ASSIGNMENTS','Transfira ou encerre as unidades vigentes antes de excluir a administradora.');
    if(!force&&stays)fail(409,'AGENCY_ACTIVE_STAYS','Conclua, cancele ou transfira as hospedagens em aberto antes de excluir a administradora.');
    if(!force&&tasks)fail(409,'AGENCY_ACTIVE_TASKS','Conclua ou cancele as tarefas abertas antes de excluir a administradora.');
    if(!force&&futureAssignments)fail(409,'AGENCY_FUTURE_ASSIGNMENTS','Esta administradora possui vínculos futuros; confirme a remoção para liberar as unidades.');
    if(force&&assignments)await c.query("UPDATE flat.agency_assignments SET valid_until=now() WHERE agency_id=$1 AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now())",[agency[1]]);
    if(force&&futureAssignments)await c.query('SELECT flat.retire_future_assignments($1,$2)',[agency[1],cid]);
    const invitations=(await c.query('SELECT id FROM flat.list_invitations(ARRAY[$1]::uuid[]) WHERE consumed_at IS NULL AND revoked_at IS NULL',[agency[1]])).rows;
    for(const invitation of invitations)await c.query('SELECT flat.revoke_invitation($1)',[invitation.id]);
    const members=(await c.query("SELECT user_id FROM flat.agency_users WHERE agency_id=$1 AND tenant_id=$2 AND context_id=$3 AND status='active' FOR UPDATE",[agency[1],s.tenantId,s.contextId])).rows;
    for(const member of members){
     if(member.user_id===s.userId)await c.query("UPDATE flat.agency_users SET status='suspended' WHERE agency_id=$1 AND user_id=$2 AND tenant_id=$3 AND context_id=$4 AND status='active'",[agency[1],member.user_id,s.tenantId,s.contextId]);
     else await c.query('SELECT flat.suspend_member($1,$2)',[agency[1],member.user_id]);
    }
    await c.query("UPDATE flat.agencies SET status='suspended' WHERE id=$1",[agency[1]]);
    await audit(c,s,'flat.agency.suspended','FlatAgency',agency[1],cid,{name:found.name,forced:force,closedAssignments:assignments,removedFutureAssignments:futureAssignments,openStays:stays,openTasks:tasks,suspendedMembers:members.length,revokedInvitations:invitations.length});
   });}catch(error){mapDb(error,fail);}send(res,200,await dashboard(s),cid);return true;
  }
  if(path==='/v1/flat/assignments/transfer'&&req.method==='POST'){
   requireRole(s,writeRoles,fail);const b=await readJson(req),unitId=validId(b.unitId,fail,'Unidade'),agencyId=validId(b.agencyId,fail,'Administradora'),effectiveAt=date(b.effectiveAt,fail,'Vigência');
   if(new Date(effectiveAt).getTime()<Date.now()-60000)fail(400,'VALIDATION_ERROR','A transferência não pode ser retroativa.');
   const transferStayIds=Array.isArray(b.transferStayIds)?b.transferStayIds:[];
   if(transferStayIds.some(id=>!uuid.test(id))||new Set(transferStayIds).size!==transferStayIds.length)fail(400,'VALIDATION_ERROR','Lista de hospedagens inválida.');
   try{await scoped(s,async c=>{await c.query('SELECT id FROM flat.units WHERE id=$1 AND tenant_id=$2 AND context_id=$3 FOR UPDATE',[unitId,s.tenantId,s.contextId]);
    const current=(await c.query(`SELECT id,agency_id,valid_from FROM flat.agency_assignments WHERE unit_id=$1 AND valid_from<=$2 AND (valid_until IS NULL OR valid_until>$2) FOR UPDATE`,[unitId,effectiveAt])).rows[0];
    if(!current||current.agency_id===agencyId)fail(409,'ASSIGNMENT_INVALID','Escolha uma nova administradora para a unidade.');
    if(new Date(effectiveAt)<=new Date(current.valid_from))fail(409,'ASSIGNMENT_INVALID','A vigência deve ser posterior ao vínculo atual.');
    const agency=(await c.query('SELECT id FROM flat.agencies WHERE id=$1 AND status=\'active\'',[agencyId])).rows[0];if(!agency)fail(404,'AGENCY_NOT_FOUND','Administradora indisponível.');
    const active=(await c.query(`SELECT id FROM flat.stays WHERE unit_id=$1 AND agency_id=$2 AND status IN ('scheduled','checked_in') AND check_in<$3 AND check_out>$3`,[unitId,current.agency_id,effectiveAt])).rows;if(active.length)fail(409,'ACTIVE_STAY','Adie a transferência até o fim da hospedagem em andamento.');
    const future=(await c.query(`SELECT id FROM flat.stays WHERE unit_id=$1 AND agency_id=$2 AND status='scheduled' AND check_in>=$3 FOR UPDATE`,[unitId,current.agency_id,effectiveAt])).rows.map(row=>row.id);
    if(future.length!==transferStayIds.length||future.some(id=>!transferStayIds.includes(id)))fail(409,'FUTURE_STAYS','Confirme explicitamente todas as hospedagens futuras a transferir.');
    await c.query('UPDATE flat.agency_assignments SET valid_until=$1 WHERE id=$2',[effectiveAt,current.id]);
    await c.query('INSERT INTO flat.agency_assignments(id,tenant_id,context_id,unit_id,agency_id,valid_from,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),s.tenantId,s.contextId,unitId,agencyId,effectiveAt,s.userId]);
    if(future.length)await c.query('UPDATE flat.stays SET agency_id=$1,version=version+1,updated_at=now() WHERE id=ANY($2::uuid[])',[agencyId,future]);
    await audit(c,s,'flat.assignment.transferred','FlatUnit',unitId,cid,{from:current.agency_id,to:agencyId,effectiveAt,stays:future.length});
   });}catch(error){mapDb(error,fail);}send(res,200,await dashboard(s),cid);return true;
  }
  const invite=path.match(/^\/v1\/flat\/agencies\/([0-9a-f-]{36})\/invitations$/i);
  if(invite&&req.method==='POST'){
   requireRole(s,['owner','admin','unit_manager'],fail);const b=await readJson(req),name=clean(b.name,'Nome'),address=clean(b.email,'E-mail',254).toLowerCase();
   if(!email.test(address)||!['manager','staff'].includes(b.role)||(!writeRoles.includes(s.role)&&b.role!=='staff')||(b.role==='staff'&&!['cleaning','maintenance'].includes(b.workArea)))fail(400,'VALIDATION_ERROR','Confira o perfil e e-mail.');
   const secret=token(48);
   try{const result=await scoped(s,c=>c.query('SELECT flat.issue_invitation($1,$2,$3,$4,$5,$6,$7) AS data',[invite[1],name,address,b.role,b.role==='staff'?b.workArea:null,tokenHash(secret),cid]));
    send(res,201,{...result.rows[0].data,activationPath:`/flat/ativar#convite=${secret}`},cid);
   }catch(error){mapDb(error,fail);}return true;
  }
  const revoke=path.match(/^\/v1\/flat\/invitations\/([0-9a-f-]{36})$/i);
  if(revoke&&req.method==='DELETE'){
   requireRole(s,['owner','admin','unit_manager'],fail);
   try{await scoped(s,async c=>{await c.query('SELECT flat.revoke_invitation($1)',[revoke[1]]);await audit(c,s,'flat.invitation.revoked','FlatInvitation',revoke[1],cid,{});});}catch(error){mapDb(error,fail);}send(res,200,await dashboard(s),cid);return true;
  }
  const member=path.match(/^\/v1\/flat\/agencies\/([0-9a-f-]{36})\/users\/([0-9a-f-]{36})$/i);
  if(member&&req.method==='PATCH'){
   requireRole(s,['owner','admin','unit_manager'],fail);const b=await readJson(req);
   if(b.status!=='suspended')fail(400,'VALIDATION_ERROR','Somente suspensão de acesso é permitida.');
   await scoped(s,async c=>{const row=(await c.query('SELECT role,status FROM flat.agency_users WHERE agency_id=$1 AND user_id=$2 FOR UPDATE',[member[1],member[2]])).rows[0];
    if(!row)fail(404,'MEMBER_NOT_FOUND','Usuário não encontrado.');
    if(!writeRoles.includes(s.role)){const own=await agencyIds(c,s,'manager');if(!own.includes(member[1])||row.role!=='staff')fail(403,'MEMBER_DENIED','A administradora só pode suspender sua equipe operacional.');}
    if(member[2]===s.userId)fail(409,'SELF_SUSPENSION','Não suspenda seu próprio acesso.');
    await c.query('SELECT flat.suspend_member($1,$2)',[member[1],member[2]]);
    await audit(c,s,'flat.member.suspended','User',member[2],cid,{agencyId:member[1]});
   });send(res,200,await dashboard(s),cid);return true;
  }
  const unit=path.match(/^\/v1\/flat\/units\/([0-9a-f-]{36})$/i);
  if(unit&&req.method==='PATCH'){
   requireRole(s,writeRoles,fail);const b=await readJson(req),capacity=Number(b.capacity),rules=clean(b.rules,'Regras',2000,false);
   if(!Number.isInteger(capacity)||capacity<1||capacity>30)fail(400,'VALIDATION_ERROR','Capacidade inválida.');
   await scoped(s,async c=>{const row=await c.query('UPDATE flat.units SET capacity=$1,rules=$2,updated_at=now() WHERE id=$3 AND tenant_id=$4 AND context_id=$5 RETURNING id',[capacity,rules,unit[1],s.tenantId,s.contextId]);if(!row.rowCount)fail(404,'UNIT_NOT_FOUND','Unidade não encontrada.');await audit(c,s,'flat.unit.updated','FlatUnit',unit[1],cid,{capacity});});send(res,200,await dashboard(s),cid);return true;
  }
  if(path==='/v1/flat/operations/units'&&req.method==='POST'){
   requireRole(s,writeRoles,fail);const b=await readJson(req),code=clean(b.code,'Identificação',40),name=clean(b.name,'Nome da unidade'),floor=clean(b.floor,'Andar',40,false),capacity=Number(b.capacity);
   if(!Number.isInteger(capacity)||capacity<1||capacity>30)fail(400,'VALIDATION_ERROR','Capacidade inválida.');
   try{await scoped(s,async c=>{const id=randomUUID();await c.query('INSERT INTO flat.units(id,tenant_id,context_id,code,name,floor,capacity,rules,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,s.tenantId,s.contextId,code,name,floor,capacity,clean(b.rules,'Regras',2000,false),s.userId]);await audit(c,s,'flat.unit.created','FlatUnit',id,cid,{code});});}catch(error){mapDb(error,fail);}send(res,201,await dashboard(s),cid);return true;
  }
  if(path==='/v1/flat/operations/stays'&&req.method==='POST'){
   requireRole(s,['owner','admin','unit_manager'],fail);const b=await readJson(req),unitId=validId(b.unitId,fail,'Unidade'),checkIn=date(b.checkIn,fail,'Entrada'),checkOut=date(b.checkOut,fail,'Saída'),source=clean(b.source,'Origem',20);
   if(!['airbnb','booking','direct','other'].includes(source)||new Date(checkOut)<=new Date(checkIn))fail(400,'VALIDATION_ERROR','Período ou origem inválidos.');
   const occupants=Array.isArray(b.occupants)?b.occupants:[];
   if(occupants.length<1||occupants.length>30)fail(400,'VALIDATION_ERROR','Informe todas as pessoas da hospedagem.');
   const people=occupants.map(p=>({name:clean(p.name,'Nome da pessoa'),document:clean(p.document,'Documento',80,false)}));
   const contact=clean(b.contact,'Contato',80,false),reference=clean(b.bookingReference,'Referência',100,false),notes=clean(b.notes,'Observações',1000,false);
   await scoped(s,async c=>{await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[unitId]);
    const unit=(await c.query('SELECT u.id,u.capacity,u.status,coalesce(o.readiness,\'ready\') AS readiness FROM flat.units u LEFT JOIN flat.unit_operations o ON o.unit_id=u.id WHERE u.id=$1',[unitId])).rows[0];
    if(!unit||unit.status!=='active'||unit.readiness==='blocked')fail(409,'UNIT_UNAVAILABLE','Unidade inativa ou bloqueada para manutenção.');
    if(people.length>unit.capacity)fail(409,'CAPACITY_EXCEEDED','Quantidade de hóspedes maior que a capacidade da unidade.');
    const assignment=(await c.query(`SELECT agency_id FROM flat.agency_assignments WHERE unit_id=$1 AND valid_from<=$2 AND (valid_until IS NULL OR valid_until>=$3) LIMIT 1`,[unitId,checkIn,checkOut])).rows[0];
    if(!assignment)fail(409,'AGENCY_REQUIRED','Vincule uma administradora por todo o período antes de cadastrar.');
    if(s.role==='unit_manager'&&!(await agencyIds(c,s,'manager')).includes(assignment.agency_id))fail(403,'UNIT_DENIED','Esta unidade não pertence à sua administradora.');
    const overlap=(await c.query(`SELECT id FROM flat.stays WHERE unit_id=$1 AND status IN ('scheduled','checked_in') AND check_in<$3 AND check_out>$2 LIMIT 1`,[unitId,checkIn,checkOut])).rowCount;
    if(overlap)fail(409,'STAY_OVERLAP','Já existe uma hospedagem nessa unidade e período.');
    const id=randomUUID();await c.query(`INSERT INTO flat.stays(id,tenant_id,context_id,unit_id,agency_id,guest_name,document,contact,source,booking_reference,check_in,check_out,guest_count,notes,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,[id,s.tenantId,s.contextId,unitId,assignment.agency_id,people[0].name,people[0].document,contact,source,reference,checkIn,checkOut,people.length,notes,s.userId]);
    for(const p of people)await c.query('INSERT INTO flat.stay_guests(id,tenant_id,context_id,stay_id,name,document) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),s.tenantId,s.contextId,id,p.name,p.document]);
    await event(c,s,id,'created',null);await audit(c,s,'flat.stay.created','FlatStay',id,cid,{unitId,agencyId:assignment.agency_id,source});
   });send(res,201,await dashboard(s),cid);return true;
  }
  const stay=path.match(/^\/v1\/flat\/operations\/stays\/([0-9a-f-]{36})$/i);
  if(stay&&req.method==='GET'){
   requireRole(s,['owner','admin','operator','unit_manager'],fail);
   const data=await scoped(s,async c=>{const row=(await c.query('SELECT * FROM flat.stays WHERE id=$1 AND tenant_id=$2 AND context_id=$3',[stay[1],s.tenantId,s.contextId])).rows[0];if(!row)fail(404,'STAY_NOT_FOUND','Hospedagem não encontrada.');
    if(s.role==='unit_manager'&&!(await agencyIds(c,s,'manager')).includes(row.agency_id))fail(403,'STAY_DENIED','Hospedagem fora da sua carteira.');
    const guests=(await c.query('SELECT id,name,document,verified_at,verified_by FROM flat.stay_guests WHERE stay_id=$1 ORDER BY name',[stay[1]])).rows;
    const timeline=(await c.query('SELECT action,reason,actor_id,created_at FROM flat.stay_events WHERE stay_id=$1 ORDER BY created_at',[stay[1]])).rows;
    const finance=s.role==='operator'?null:(await c.query('SELECT * FROM flat.stay_finance WHERE stay_id=$1',[stay[1]])).rows[0]||null;
    await audit(c,s,'flat.stay.details.viewed','FlatStay',stay[1],cid,{documents:guests.some(g=>Boolean(g.document))});return {stay:row,guests,timeline,finance};});send(res,200,data,cid);return true;
  }
  if(stay&&req.method==='PATCH'){
   requireRole(s,['owner','admin','unit_manager'],fail);const b=await readJson(req),action=clean(b.action,'Ação',20),reason=clean(b.reason,'Justificativa',500,action==='edit'?false:true);
   if(!['edit','cancel'].includes(action))fail(400,'VALIDATION_ERROR','Ação inválida.');
   await scoped(s,async c=>{const row=(await c.query('SELECT * FROM flat.stays WHERE id=$1 FOR UPDATE',[stay[1]])).rows[0];if(!row)fail(404,'STAY_NOT_FOUND','Hospedagem não encontrada.');
    if(s.role==='unit_manager'&&!(await agencyIds(c,s,'manager')).includes(row.agency_id))fail(403,'STAY_DENIED','Hospedagem fora da sua carteira.');
    if(row.status!=='scheduled'||row.version!==Number(b.version))fail(409,'STAY_CHANGED','A hospedagem mudou. Atualize antes de editar.');
    if(action==='cancel'){await c.query("UPDATE flat.stays SET status='cancelled',portaria_status='cancelled',version=version+1,updated_at=now() WHERE id=$1",[stay[1]]);}
    else{const checkIn=date(b.checkIn,fail,'Entrada'),checkOut=date(b.checkOut,fail,'Saída');if(new Date(checkOut)<=new Date(checkIn))fail(400,'VALIDATION_ERROR','Período inválido.');
     await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[row.unit_id]);
     const overlap=(await c.query(`SELECT 1 FROM flat.stays WHERE unit_id=$1 AND id<>$2 AND status IN ('scheduled','checked_in') AND check_in<$4 AND check_out>$3 LIMIT 1`,[row.unit_id,stay[1],checkIn,checkOut])).rowCount;
     if(overlap)fail(409,'STAY_OVERLAP','O novo período conflita com outra hospedagem.');
     const assignment=(await c.query('SELECT 1 FROM flat.agency_assignments WHERE unit_id=$1 AND agency_id=$2 AND valid_from<=$3 AND (valid_until IS NULL OR valid_until>=$4)',[row.unit_id,row.agency_id,checkIn,checkOut])).rowCount;
     if(!assignment)fail(409,'ASSIGNMENT_CHANGED','A administradora não cobre o novo período.');
     await c.query('UPDATE flat.stays SET check_in=$1,check_out=$2,booking_reference=$3,contact=$4,notes=$5,version=version+1,updated_at=now() WHERE id=$6',[checkIn,checkOut,clean(b.bookingReference,'Referência',100,false),clean(b.contact,'Contato',80,false),clean(b.notes,'Observações',1000,false),stay[1]]);
    }
    await event(c,s,stay[1],action==='edit'?'rescheduled':'cancelled',reason);await audit(c,s,'flat.stay.'+action,'FlatStay',stay[1],cid,{reason});
   });send(res,200,await dashboard(s),cid);return true;
  }
  const action=path.match(/^\/v1\/flat\/operations\/stays\/([0-9a-f-]{36})\/actions$/i);
  if(action&&req.method==='POST'){
   requireRole(s,['owner','admin','operator'],fail);const b=await readJson(req),next=clean(b.action,'Ação',20),reason=clean(b.reason,'Justificativa',500,false);
   if(!['acknowledge','check_in','check_out','no_show'].includes(next))fail(400,'VALIDATION_ERROR','Ação inválida.');
   await scoped(s,async c=>{const row=(await c.query('SELECT * FROM flat.stays WHERE id=$1 FOR UPDATE',[action[1]])).rows[0];if(!row)fail(404,'STAY_NOT_FOUND','Hospedagem não encontrada.');
    if(next==='acknowledge'){if(row.status!=='scheduled'||row.portaria_status!=='pending')fail(409,'STATUS_DENIED','A chegada já foi tratada.');await c.query("UPDATE flat.stays SET portaria_status='acknowledged',version=version+1,updated_at=now() WHERE id=$1",[action[1]]);}
    if(next==='no_show'){if(row.status!=='scheduled'||!reason||new Date(row.check_in)>new Date())fail(409,'STATUS_DENIED','Registre a ausência após o horário previsto, informando o motivo.');await c.query("UPDATE flat.stays SET status='no_show',version=version+1,updated_at=now() WHERE id=$1",[action[1]]);}
    if(next==='check_in'){
     if(row.status!=='scheduled'||row.portaria_status!=='acknowledged')fail(409,'STATUS_DENIED','Confirme a chegada com a portaria antes do check-in.');
     const unit=(await c.query('SELECT readiness FROM flat.unit_operations WHERE unit_id=$1 FOR UPDATE',[row.unit_id])).rows[0];
     if(unit?.readiness==='blocked')fail(409,'UNIT_BLOCKED','A unidade está bloqueada para manutenção e não admite check-in.');
     if(unit?.readiness!=='ready'&&(!writeRoles.includes(s.role)||!reason))fail(409,'UNIT_NOT_READY','A unidade precisa estar pronta. Exceção somente pelo gestor, com justificativa.');
     if((new Date(row.check_in)>new Date()||new Date(row.check_out)<new Date())&&!reason)fail(409,'ARRIVAL_EXCEPTION','Entrada fora do período previsto exige justificativa.');
     const ids=Array.isArray(b.verifiedGuestIds)?b.verifiedGuestIds:[];
     const registered=(await c.query('SELECT id FROM flat.stay_guests WHERE stay_id=$1 FOR UPDATE',[action[1]])).rows.map(g=>g.id);
     if(registered.length!==row.guest_count||ids.length!==registered.length||registered.some(id=>!ids.includes(id))||new Set(ids).size!==ids.length)fail(409,'GUESTS_NOT_VERIFIED','Confira a identidade de todas as pessoas cadastradas antes do check-in.');
     await c.query('UPDATE flat.stay_guests SET verified_at=now(),verified_by=$1 WHERE stay_id=$2',[s.userId,action[1]]);
     await c.query("UPDATE flat.stays SET status='checked_in',actual_check_in=now(),checked_in_by=$1,version=version+1,updated_at=now() WHERE id=$2",[s.userId,action[1]]);
    }
    if(next==='check_out'){
     if(row.status!=='checked_in')fail(409,'STATUS_DENIED','Somente uma hospedagem ativa pode sair.');
     await c.query("UPDATE flat.stays SET status='checked_out',actual_check_out=now(),checked_out_by=$1,version=version+1,updated_at=now() WHERE id=$2",[s.userId,action[1]]);
     await c.query("UPDATE flat.unit_operations SET readiness=CASE WHEN readiness='blocked' THEN 'blocked' ELSE 'dirty' END,updated_by=$1,updated_at=now() WHERE unit_id=$2",[s.userId,row.unit_id]);
     await c.query("INSERT INTO flat.tasks(id,tenant_id,context_id,unit_id,agency_id,stay_id,kind,title,created_by) VALUES($1,$2,$3,$4,$5,$6,'cleaning','Preparar unidade após saída',$7)",[randomUUID(),s.tenantId,s.contextId,row.unit_id,row.agency_id,action[1],s.userId]);
    }
    await event(c,s,action[1],next,reason);await audit(c,s,'flat.reception.'+next,'FlatStay',action[1],cid,{reason});
   });send(res,200,await dashboard(s),cid);return true;
  }
  if(path==='/v1/flat/tasks'&&req.method==='POST'){
   requireRole(s,['owner','admin','unit_manager'],fail);const b=await readJson(req),unitId=validId(b.unitId,fail,'Unidade'),kind=clean(b.kind,'Tipo',20),title=clean(b.title,'Título',160),details=clean(b.details,'Detalhes',1000,false);
   if(!['cleaning','maintenance'].includes(kind))fail(400,'VALIDATION_ERROR','Tipo inválido.');
   await scoped(s,async c=>{const agency=(await c.query('SELECT agency_id FROM flat.agency_assignments WHERE unit_id=$1 AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) LIMIT 1',[unitId])).rows[0];
    if(!agency||s.role==='unit_manager'&&!(await agencyIds(c,s,'manager')).includes(agency.agency_id))fail(403,'UNIT_DENIED','Unidade fora da carteira.');
    const assigned=b.assignedUserId?validId(b.assignedUserId,fail,'Responsável'):null;
    if(assigned){const member=(await c.query('SELECT 1 FROM flat.agency_users WHERE agency_id=$1 AND user_id=$2 AND role=\'staff\' AND work_area=$3 AND status=\'active\'',[agency.agency_id,assigned,kind])).rowCount;if(!member)fail(409,'STAFF_DENIED','Equipe não habilitada para essa tarefa.');}
    const id=randomUUID();await c.query('INSERT INTO flat.tasks(id,tenant_id,context_id,unit_id,agency_id,kind,title,details,assigned_user_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[id,s.tenantId,s.contextId,unitId,agency.agency_id,kind,title,details,assigned,s.userId]);
    if(kind==='maintenance')await c.query("UPDATE flat.unit_operations SET readiness='blocked',reason=$1,updated_by=$2,updated_at=now() WHERE unit_id=$3",[title,s.userId,unitId]);
    await audit(c,s,'flat.task.created','FlatTask',id,cid,{unitId,kind});
   });send(res,201,await dashboard(s),cid);return true;
  }
  const taskPhoto=path.match(/^\/v1\/flat\/tasks\/([0-9a-f-]{36})\/photos\/([1-4])$/i);
  if(taskPhoto&&req.method==='GET'){
   requireRole(s,['owner','admin','unit_manager','flat_staff'],fail);
   const data=await scoped(s,async c=>{
    const staff=s.role==='flat_staff',own=await agencyIds(c,s,staff?'staff':'manager');
    return (await c.query(`SELECT p.data FROM flat.task_photos p JOIN flat.tasks t ON t.id=p.task_id
      WHERE p.task_id=$1 AND p.slot=$2 AND ($3::boolean OR (t.agency_id=ANY($4::uuid[]) AND ($5::boolean IS FALSE OR t.assigned_user_id=$6)))`,
      [taskPhoto[1],Number(taskPhoto[2]),writeRoles.includes(s.role),own||[],staff,s.userId])).rows[0]?.data;
   });
   if(!data)fail(404,'TASK_PHOTO_NOT_FOUND','Foto não encontrada para esta tarefa.');
   sendTaskPhoto(res,data);return true;
  }
  if(taskPhoto&&req.method==='POST'){
   requireRole(s,['flat_staff'],fail);
   rateLimit(`flat-task-photo:${s.userId}`,24,60000);
   const taskId=taskPhoto[1],slot=Number(taskPhoto[2]);
   const allowed=await scoped(s,async c=>(await c.query(`SELECT 1 FROM flat.tasks t JOIN flat.agency_users a ON a.agency_id=t.agency_id
    AND a.user_id=$2 AND a.role='staff' AND a.work_area=t.kind AND a.status='active'
    WHERE t.id=$1 AND t.assigned_user_id=$2 AND t.status='in_progress'`,[taskId,s.userId])).rowCount);
   if(!allowed)fail(403,'TASK_PHOTO_DENIED','Inicie uma tarefa atribuída a você antes de enviar fotos.');
   const body=await readJson(req),data=await normalizeTaskPhoto(body.data),fingerprint=createHash('sha256').update(data).digest('hex');
   await scoped(s,async c=>{
    const row=(await c.query('SELECT id,tenant_id,context_id,agency_id,kind,status,assigned_user_id FROM flat.tasks WHERE id=$1 FOR UPDATE',[taskId])).rows[0];
    if(!row||row.status!=='in_progress'||row.assigned_user_id!==s.userId)fail(409,'TASK_CHANGED','A tarefa mudou. Atualize a lista antes de enviar a foto.');
    const active=(await c.query("SELECT 1 FROM flat.agency_users WHERE agency_id=$1 AND user_id=$2 AND role='staff' AND work_area=$3 AND status='active'",[row.agency_id,s.userId,row.kind])).rowCount;
    if(!active)fail(403,'TASK_PHOTO_DENIED','Seu acesso a esta tarefa não está ativo.');
    const duplicate=(await c.query('SELECT 1 FROM flat.task_photos WHERE task_id=$1 AND slot<>$2 AND fingerprint=$3',[taskId,slot,fingerprint])).rowCount;
    if(duplicate)fail(409,'TASK_PHOTO_DUPLICATE','Esta imagem já foi usada em outro espaço. Envie quatro fotos diferentes.');
    await c.query(`INSERT INTO flat.task_photos(tenant_id,context_id,task_id,slot,data,fingerprint,uploaded_by)
      VALUES($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT(task_id,slot) DO UPDATE SET data=excluded.data,fingerprint=excluded.fingerprint,uploaded_by=excluded.uploaded_by,uploaded_at=now()`,
      [s.tenantId,s.contextId,taskId,slot,data,fingerprint,s.userId]);
    await audit(c,s,'flat.task.photo_saved','FlatTask',taskId,cid,{slot});
   });
   send(res,200,await dashboard(s),cid);return true;
  }
  const task=path.match(/^\/v1\/flat\/tasks\/([0-9a-f-]{36})$/i);
  if(task&&req.method==='PATCH'){
   requireRole(s,['owner','admin','unit_manager','flat_staff'],fail);const b=await readJson(req),assign=b.action==='assign',reopen=b.action==='reopen',next=assign?'assigned':reopen?'reopened':clean(b.status,'Estado',20);
   if(!assign&&!reopen&&!['in_progress','done','verified'].includes(next))fail(400,'VALIDATION_ERROR','Estado inválido.');
   await scoped(s,async c=>{const row=(await c.query('SELECT * FROM flat.tasks WHERE id=$1 FOR UPDATE',[task[1]])).rows[0];if(!row)fail(404,'TASK_NOT_FOUND','Tarefa não encontrada.');
    if(!writeRoles.includes(s.role)&&!(await agencyIds(c,s,s.role==='flat_staff'?'staff':'manager')).includes(row.agency_id))fail(403,'TASK_DENIED','Tarefa fora da sua carteira.');
    if(assign){
     if(s.role==='flat_staff'||!['open','in_progress'].includes(row.status))fail(403,'TASK_DENIED','Esta tarefa não pode ser atribuída agora.');
     const userId=validId(b.assignedUserId,fail,'Responsável');
     const member=(await c.query("SELECT 1 FROM flat.agency_users WHERE agency_id=$1 AND user_id=$2 AND role='staff' AND work_area=$3 AND status='active'",[row.agency_id,userId,row.kind])).rowCount;
     if(!member)fail(409,'STAFF_DENIED','Escolha um colaborador ativo da área correspondente.');
     await c.query('UPDATE flat.tasks SET assigned_user_id=$1,updated_by=$2,updated_at=now() WHERE id=$3',[userId,s.userId,task[1]]);
     await audit(c,s,'flat.task.assigned','FlatTask',task[1],cid,{assignedUserId:userId});return;
    }
    if(reopen){
     if(s.role==='flat_staff'||row.status!=='done')fail(409,'TASK_CHANGED','A tarefa não está aguardando conferência.');
     const reason=clean(b.reason,'Motivo para refazer',500);
     await c.query("UPDATE flat.tasks SET status='in_progress',review_note=$1,updated_by=$2,updated_at=now() WHERE id=$3",[reason,s.userId,task[1]]);
     if(row.kind==='cleaning')await c.query("UPDATE flat.unit_operations SET readiness=CASE WHEN readiness='blocked' THEN 'blocked' ELSE 'cleaning' END,updated_by=$1,updated_at=now() WHERE unit_id=$2",[s.userId,row.unit_id]);
     await audit(c,s,'flat.task.reopened','FlatTask',task[1],cid,{reason});return;
    }
    if(s.role==='flat_staff'&&(next==='verified'||row.assigned_user_id!==s.userId||!(await c.query('SELECT 1 FROM flat.agency_users WHERE agency_id=$1 AND user_id=$2 AND role=\'staff\' AND work_area=$3 AND status=\'active\'',[row.agency_id,s.userId,row.kind])).rowCount))fail(403,'TASK_DENIED','A tarefa não está atribuída a você.');
    if((next==='in_progress'&&row.status!=='open')||(next==='done'&&row.status!=='in_progress')||(next==='verified'&&row.status!=='done'))fail(409,'TASK_CHANGED','O estado da tarefa mudou. Atualize a lista.');
    if(row.photo_required&&['done','verified'].includes(next)){
     const count=(await c.query('SELECT count(*)::int AS count FROM flat.task_photos WHERE task_id=$1',[task[1]])).rows[0].count;
     if(count!==4)fail(409,'TASK_PHOTOS_REQUIRED','Envie as quatro fotos da tarefa antes de concluí-la ou aprová-la.');
    }
    await c.query("UPDATE flat.tasks SET status=$1,review_note=CASE WHEN $1='done' THEN NULL ELSE review_note END,updated_by=$2,updated_at=now() WHERE id=$3",[next,s.userId,task[1]]);
    if(row.kind==='cleaning'&&next==='done')await c.query("UPDATE flat.unit_operations SET readiness=CASE WHEN readiness='blocked' THEN 'blocked' ELSE 'inspection' END,updated_by=$1,updated_at=now() WHERE unit_id=$2",[s.userId,row.unit_id]);
    if(next==='verified'){
     const blockers=(await c.query("SELECT 1 FROM flat.tasks WHERE unit_id=$1 AND id<>$2 AND status NOT IN ('verified','cancelled') LIMIT 1",[row.unit_id,task[1]])).rowCount;
     if(row.kind==='maintenance'&&!blockers)await c.query("UPDATE flat.unit_operations SET readiness='dirty',reason=NULL,updated_by=$1,updated_at=now() WHERE unit_id=$2",[s.userId,row.unit_id]);
     else if(!blockers)await c.query("UPDATE flat.unit_operations SET readiness='ready',reason=NULL,updated_by=$1,updated_at=now() WHERE unit_id=$2",[s.userId,row.unit_id]);
    }
    await audit(c,s,'flat.task.'+next,'FlatTask',task[1],cid,{});
   });send(res,200,await dashboard(s),cid);return true;
  }
  const finance=path.match(/^\/v1\/flat\/operations\/stays\/([0-9a-f-]{36})\/finance$/i);
  if(finance&&req.method==='PUT'){
   requireRole(s,['owner','admin','unit_manager'],fail);const b=await readJson(req);
   const gross=money(b.grossCents,fail,'Valor'),fee=money(b.feeCents,fail,'Taxas'),expense=money(b.expenseCents,fail,'Despesas'),recorded=money(b.payoutRecordedCents,fail,'Repasse registrado');
   if(fee+expense>gross||!['pending','reviewed','reconciled'].includes(b.status)||(b.status==='reconciled'&&recorded!==gross-fee-expense))fail(400,'VALIDATION_ERROR','Confira valores e situação da conciliação.');
   const note=clean(b.note,'Observação',1000,false);
   await scoped(s,async c=>{const row=(await c.query('SELECT agency_id FROM flat.stays WHERE id=$1',[finance[1]])).rows[0];if(!row||!row.agency_id)fail(404,'STAY_NOT_FOUND','Hospedagem não encontrada.');
    if(s.role==='unit_manager'&&!(await agencyIds(c,s,'manager')).includes(row.agency_id))fail(403,'FINANCE_DENIED','Financeiro fora da sua carteira.');
    await c.query(`INSERT INTO flat.stay_finance(stay_id,tenant_id,context_id,agency_id,gross_cents,fee_cents,expense_cents,payout_expected_cents,payout_recorded_cents,status,note,updated_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT(stay_id) DO UPDATE SET gross_cents=excluded.gross_cents,fee_cents=excluded.fee_cents,expense_cents=excluded.expense_cents,payout_expected_cents=excluded.payout_expected_cents,payout_recorded_cents=excluded.payout_recorded_cents,status=excluded.status,note=excluded.note,updated_by=excluded.updated_by,updated_at=now()`,[finance[1],s.tenantId,s.contextId,row.agency_id,gross,fee,expense,gross-fee-expense,recorded,b.status,note,s.userId]);
    await event(c,s,finance[1],'finance_'+b.status,note);await audit(c,s,'flat.finance.updated','FlatStay',finance[1],cid,{status:b.status});
   });send(res,200,await dashboard(s),cid);return true;
  }
  return false;
 }
 return {public:publicHandler,private:privateHandler};
}
