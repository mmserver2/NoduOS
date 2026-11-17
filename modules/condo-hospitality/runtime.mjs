const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function value(input,name,max=120,required=true){
 if(input==null||input===''){if(required)throw Object.assign(new Error(`${name} é obrigatório`),{status:400,code:'VALIDATION_ERROR'});return null;}
 if(typeof input!=='string'||!input.trim()||input.trim().length>max)throw Object.assign(new Error(`${name} inválido`),{status:400,code:'VALIDATION_ERROR'});
 return input.trim();
}
function allowed(session,roles){if(session.user.organizationType!=='hospitality_flat'||!roles.includes(session.role))throw Object.assign(new Error('Ação indisponível para este perfil ou espaço.'),{status:403,code:'FLAT_SCOPE_DENIED'});}
export const flatManagerRoutes=new Set(['GET /v1/flat/dashboard','POST /v1/flat/stays','GET /v1/auth/me','GET /v1/auth/contexts','POST /v1/auth/context','POST /v1/auth/logout','POST /v1/auth/initial-password','GET /v1/account','PATCH /v1/account','GET /v1/settings','GET /v1/ui/modules']);
export function allowsFlatManagerRequest(method,path){return flatManagerRoutes.has(`${method} ${path}`)||(method==='PATCH'&&/^\/v1\/flat\/stays\/[0-9a-f-]{36}$/i.test(path));}
export function flatHandler(d){
 const {withTenant,send,fail,readJson,hashPassword,randomUUID,audit,idempotent,enabledModules}=d;
 async function dashboard(s){return withTenant(s,async c=>{
  const restricted=s.role==='unit_manager';
  const filter=restricted?" AND EXISTS(SELECT 1 FROM flat.unit_managers m WHERE m.unit_id=u.id AND m.user_id=$3 AND m.status='active')":'';
  const units=(await c.query('SELECT u.id,u.code,u.name,u.floor,u.status FROM flat.units u WHERE u.tenant_id=$1 AND u.context_id=$2'+filter+' ORDER BY u.code',[s.tenantId,s.contextId,...(restricted?[s.userId]:[])])).rows;
  const ids=units.map(x=>x.id);
  const stays=ids.length?(await c.query(`SELECT s.id,s.unit_id,u.code AS unit_code,u.name AS unit_name,s.guest_name,s.document,s.contact,s.source,s.booking_reference,s.check_in,s.check_out,s.guest_count,s.status,s.portaria_status,s.notes,s.created_at FROM flat.stays s JOIN flat.units u ON u.id=s.unit_id AND u.tenant_id=s.tenant_id AND u.context_id=s.context_id WHERE s.tenant_id=$1 AND s.context_id=$2 AND s.unit_id=ANY($3::uuid[]) AND (s.check_out>=now()-interval '1 day' OR (s.portaria_status='pending' AND s.status IN ('scheduled','checked_in'))) ORDER BY s.check_in LIMIT 300`,[s.tenantId,s.contextId,ids])).rows:[];
  const counts=(await c.query(`SELECT count(DISTINCT unit_id) FILTER(WHERE status='checked_in')::int AS occupied,count(*) FILTER(WHERE status='scheduled' AND (check_in AT TIME ZONE 'America/Sao_Paulo')::date=(now() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS arrivals,count(*) FILTER(WHERE portaria_status='pending' AND status IN ('scheduled','checked_in'))::int AS pending FROM flat.stays WHERE tenant_id=$1 AND context_id=$2 AND unit_id=ANY($3::uuid[])`,[s.tenantId,s.contextId,ids])).rows[0];
  const managers=['owner','admin'].includes(s.role)?(await c.query('SELECT * FROM flat.list_managers()')).rows:[];
  return {units,stays,managers,metrics:{units:units.length,occupied:counts.occupied,arrivalsToday:counts.arrivals,portariaPending:counts.pending}};
 });}
 return async(req,res,url,s,cid)=>{
  if(!url.pathname.startsWith('/v1/flat'))return false;
  allowed(s,['owner','admin','operator','unit_manager']);
  await enabledModules(s,'condo.hospitality');
  if(url.pathname==='/v1/flat/dashboard'&&req.method==='GET'){send(res,200,await dashboard(s),cid);return true;}
  if(url.pathname==='/v1/flat/units'&&req.method==='POST'){
   allowed(s,['owner','admin']);const b=await readJson(req),data={code:value(b.code,'Identificação',40),name:value(b.name,'Nome da unidade'),floor:value(b.floor,'Andar',40,false)};
   try{await withTenant(s,c=>idempotent(c,req,s,'flat.unit.create',data,async()=>{const id=randomUUID();await c.query('INSERT INTO flat.units(id,tenant_id,context_id,code,name,floor,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,s.tenantId,s.contextId,data.code,data.name,data.floor,s.userId]);await audit(c,s,'flat.unit.created','FlatUnit',id,cid,{code:data.code});return {status:201,body:{id}};}));}catch(error){if(error.code==='23505')fail(409,'UNIT_EXISTS','Já existe uma unidade com essa identificação.');throw error;}
   send(res,201,await dashboard(s),cid);return true;
  }
  if(url.pathname==='/v1/flat/managers'&&req.method==='POST'){
   if(process.env.FLAT_LEGACY_MANAGER_CREATE!=='1')fail(410,'USE_AGENCY_INVITATION','Cadastre a administradora e gere um convite seguro na nova operação de flats.');
   allowed(s,['owner','admin']);const b=await readJson(req),name=value(b.name,'Nome'),email=value(b.email,'E-mail',254).toLowerCase(),password=value(b.temporaryPassword,'Senha temporária',128);
   if(!emailPattern.test(email)||password.length<8||!/[A-Z]/.test(password)||!/[0-9]/.test(password)||!/[^A-Za-z0-9\s]/.test(password)||!Array.isArray(b.unitIds)||!b.unitIds.length||b.unitIds.length>200||b.unitIds.some(id=>!uuidPattern.test(id))||new Set(b.unitIds).size!==b.unitIds.length)fail(400,'VALIDATION_ERROR','Confira e-mail, senha temporária e unidades.');
   const credential=await hashPassword(password);
   let result;try{result=await withTenant(s,c=>c.query('SELECT flat.create_manager($1,$2,$3,$4,$5::jsonb,$6::uuid[],$7) AS id',[name,email,credential.salt,credential.hash,JSON.stringify(credential.params),b.unitIds,cid]));}catch(error){if(error.code==='23505')fail(409,'ACCOUNT_EXISTS','Este e-mail já possui uma conta. Use outro e-mail nesta primeira versão.');if(error.code==='22023')fail(400,'VALIDATION_ERROR','Confira os dados e as unidades selecionadas.');throw error;}
   send(res,201,{id:result.rows[0].id},cid);return true;
  }
  if(url.pathname==='/v1/flat/stays'&&req.method==='POST'){
   if(process.env.FLAT_LEGACY_STAY_WRITE!=='1')fail(410,'USE_FLAT_OPERATIONS','Cadastre a hospedagem pela nova operação de flats.');
   allowed(s,['owner','admin','unit_manager']);const b=await readJson(req),unitId=value(b.unitId,'Unidade',36),guestName=value(b.guestName,'Nome do locatário'),source=value(b.source,'Origem',20),checkIn=new Date(b.checkIn),checkOut=new Date(b.checkOut);
   if(!uuidPattern.test(unitId)||!['airbnb','booking','direct','other'].includes(source)||!Number.isFinite(checkIn.getTime())||!Number.isFinite(checkOut.getTime())||checkOut<=checkIn||guestName.length<2)fail(400,'VALIDATION_ERROR','Confira unidade, nome, origem e período.');
   const guestCount=Number(b.guestCount||1);if(!Number.isInteger(guestCount)||guestCount<1||guestCount>30)fail(400,'VALIDATION_ERROR','Quantidade de hóspedes inválida.');
   const data={unitId,guestName,source,checkIn:checkIn.toISOString(),checkOut:checkOut.toISOString(),guestCount,document:value(b.document,'Documento',80,false),contact:value(b.contact,'Contato',80,false),bookingReference:value(b.bookingReference,'Reserva',100,false),notes:value(b.notes,'Observações',1000,false)};
   await withTenant(s,async c=>{const permitted=await c.query(`SELECT 1 FROM flat.units u WHERE u.id=$1 AND u.tenant_id=$2 AND u.context_id=$3 AND u.status='active' ${s.role==='unit_manager'?"AND EXISTS(SELECT 1 FROM flat.unit_managers m WHERE m.unit_id=u.id AND m.user_id=$4 AND m.status='active')":''}`,[unitId,s.tenantId,s.contextId,...(s.role==='unit_manager'?[s.userId]:[])]);if(!permitted.rowCount)fail(403,'UNIT_DENIED','Unidade indisponível para esta conta.');
    await idempotent(c,req,s,'flat.stay.create',data,async()=>{await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[unitId]);const overlap=await c.query("SELECT 1 FROM flat.stays WHERE tenant_id=$1 AND context_id=$2 AND unit_id=$3 AND status IN ('scheduled','checked_in') AND check_in < $5::timestamptz AND check_out > $4::timestamptz LIMIT 1",[s.tenantId,s.contextId,unitId,data.checkIn,data.checkOut]);if(overlap.rowCount)fail(409,'STAY_OVERLAP','Já existe uma estadia nessa unidade durante esse período.');const id=randomUUID();await c.query(`INSERT INTO flat.stays(id,tenant_id,context_id,unit_id,guest_name,document,contact,source,booking_reference,check_in,check_out,guest_count,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,[id,s.tenantId,s.contextId,unitId,guestName,data.document,data.contact,source,data.bookingReference,data.checkIn,data.checkOut,guestCount,data.notes,s.userId]);await audit(c,s,'flat.stay.created','FlatStay',id,cid,{unitId,source});return {status:201,body:{id}};});
   });send(res,201,await dashboard(s),cid);return true;
  }
  const match=url.pathname.match(/^\/v1\/flat\/stays\/([0-9a-f-]{36})$/i);
  if(match&&req.method==='PATCH'){
   if(process.env.FLAT_LEGACY_STAY_WRITE!=='1')fail(410,'USE_FLAT_OPERATIONS','Registre a etapa pela nova recepção.');
   const b=await readJson(req),next=value(b.status,'Status',30);if(!['checked_in','checked_out','cancelled','acknowledged'].includes(next))fail(400,'VALIDATION_ERROR','Status inválido.');
   await withTenant(s,async c=>{const result=await c.query(`SELECT s.id,s.status,s.portaria_status FROM flat.stays s WHERE s.id=$1 AND s.tenant_id=$2 AND s.context_id=$3 ${s.role==='unit_manager'?"AND EXISTS(SELECT 1 FROM flat.unit_managers m WHERE m.unit_id=s.unit_id AND m.user_id=$4 AND m.status='active')":''} FOR UPDATE`,[match[1],s.tenantId,s.contextId,...(s.role==='unit_manager'?[s.userId]:[])]);const row=result.rows[0];if(!row)fail(404,'NOT_FOUND','Estadia não encontrada.');
    if(next==='cancelled'){if(!['owner','admin','unit_manager'].includes(s.role)||row.status!=='scheduled')fail(409,'STATUS_DENIED','Somente uma estadia programada pode ser cancelada.');}
    else {if(!['owner','admin','operator'].includes(s.role))fail(403,'PORTARIA_ONLY','Somente a portaria pode registrar esta ação.');if((next==='acknowledged'&&(row.portaria_status!=='pending'||!['scheduled','checked_in'].includes(row.status)))||(next==='checked_in'&&row.status!=='scheduled')||(next==='checked_out'&&row.status!=='checked_in'))fail(409,'STATUS_DENIED','Esta ação não é compatível com o estado atual.');}
    if(next==='acknowledged')await c.query("UPDATE flat.stays SET portaria_status='acknowledged',updated_at=now() WHERE id=$1",[match[1]]);else await c.query("UPDATE flat.stays SET status=$1,portaria_status=CASE WHEN $1='cancelled' THEN 'cancelled' ELSE portaria_status END,updated_at=now() WHERE id=$2",[next,match[1]]);
    await audit(c,s,'flat.stay.updated','FlatStay',match[1],cid,{status:next});
   });send(res,200,await dashboard(s),cid);return true;
  }
  fail(405,'METHOD_NOT_ALLOWED','Método não permitido');
 };
}
