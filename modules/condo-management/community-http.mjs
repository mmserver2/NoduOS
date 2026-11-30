import {createCommunitySpace,configureCommunitySpace,createCommunityRole,createCommunityAccessPoint,configureCommunityAccessPoint,assignCommunityRole,createCommunityPolicy,confirmCommunityReservation,requireCommunityManager} from './community-manager.mjs';
import {communityReadiness} from './community-readiness.mjs';

// Adapter is intentionally not registered in the live API. Before registration
// the caller must supply real module-entitlement checks and deploy reviewed SQL.
const routes=Object.freeze({
 spaces:{create:createCommunitySpace,table:'locations',action:'space.created'},
 roles:{create:createCommunityRole,table:'roles',action:'role.created'},
 'access-points':{create:createCommunityAccessPoint,table:'access_points',action:'access_point.created'},
 assignments:{create:assignCommunityRole,table:'assignments',action:'assignment.created'},
 policies:{create:createCommunityPolicy,table:'policies',action:'policy.created'},
});
const queries=Object.freeze({
 spaces:`SELECT l.id,s.name,s.status,l.kind,l.capacity,l.parent_id FROM community.locations l JOIN ops.spaces s ON s.id=l.id AND s.tenant_id=l.tenant_id AND s.context_id=l.context_id WHERE l.tenant_id=$1 AND l.context_id=$2 ORDER BY s.name,l.id LIMIT 200`,
 roles:`SELECT id,name,status FROM community.roles WHERE tenant_id=$1 AND context_id=$2 ORDER BY name,id LIMIT 200`,
 'access-points':`SELECT p.id,p.name,p.device_id,p.camera_device_id,p.door_number,p.opening_enabled,p.status,p.mip_device_address,coalesce(cam.condominium_id,ctrl.condominium_id) AS condominium_id FROM community.access_points p LEFT JOIN ops.devices cam ON cam.id=p.camera_device_id AND cam.tenant_id=p.tenant_id AND cam.context_id=p.context_id LEFT JOIN ops.devices ctrl ON ctrl.id=p.device_id AND ctrl.tenant_id=p.tenant_id AND ctrl.context_id=p.context_id WHERE p.tenant_id=$1 AND p.context_id=$2 ORDER BY p.name,p.id LIMIT 200`,
 assignments:`SELECT id,person_id,role_id,location_id,can_invite,valid_from,valid_until,status FROM community.assignments WHERE tenant_id=$1 AND context_id=$2 ORDER BY id LIMIT 200`,
 policies:`SELECT id,role_id,location_id,access_point_id,binding_location_id,action,effect,valid_from,valid_until,status FROM community.policies WHERE tenant_id=$1 AND context_id=$2 ORDER BY id LIMIT 200`,
});
export function communityManagerHandler({withTenant,readJson,send,fail,idempotent,randomUUID,audit,sameOrigin,requireCommunityEntitlement,deviceProfileById,clock=()=>new Date().toISOString()}){
 if(typeof requireCommunityEntitlement!=='function')throw new Error('Community entitlement enforcement is required');
 return async function handle(req,res,url,session,correlationId){
  if(url.pathname==='/v1/community/readiness'){
   requireCommunityManager(session);
   if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   await requireCommunityEntitlement(session,'spaces',false);
   const result=await withTenant(session,c=>communityReadiness(c,session));
   send(res,200,result,correlationId);return true;
  }
  if(url.pathname==='/v1/community/spaces/attach-existing'){
   requireCommunityManager(session);
   if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   await requireCommunityEntitlement(session,'spaces',true);sameOrigin(req);
   const outcome=await withTenant(session,c=>idempotent(c,req,session,'community.spaces.attach_existing',{},async()=>{
    const count=(await c.query('SELECT community.attach_existing_spaces() AS count')).rows[0].count;
    await audit(c,session,'community.spaces.attached','Community',session.contextId,correlationId,{count});
    return {status:200,body:{attached:count}};
   }));
   send(res,outcome.status,outcome.body,correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return true;
  }
  if(url.pathname==='/v1/community/opening-devices'){
   requireCommunityManager(session);
   if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   await requireCommunityEntitlement(session,'access-points',false);
   const rows=await withTenant(session,async c=>(await c.query(`SELECT id,name,kind,profile_id,integration_protocol,status FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND kind IN ('facial','access-control','camera','nvr') ORDER BY name,id LIMIT 200`,[session.tenantId,session.contextId])).rows);
   send(res,200,{items:rows.map(d=>{const profile=deviceProfileById(d.profile_id);return {...d,openingCapable:profile?.status==='ready'&&profile?.features?.includes('door-control')===true,outputCount:d.integration_protocol==='intelbras-mip1000'?8:Number(profile?.outputCount||1)};})},correlationId);return true;
  }
  if(url.pathname==='/v1/community/video-automation-options'){
   requireCommunityManager(session);if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   await requireCommunityEntitlement(session,'access-points',false);const pointId=url.searchParams.get('pointId');
   const result=await withTenant(session,async c=>{
    const point=(await c.query(`SELECT p.id,p.name,p.camera_device_id,p.device_id,p.door_number,p.opening_enabled,p.status,coalesce(cam.condominium_id,ctrl.condominium_id) AS condominium_id FROM community.access_points p LEFT JOIN ops.devices cam ON cam.id=p.camera_device_id AND cam.tenant_id=p.tenant_id AND cam.context_id=p.context_id LEFT JOIN ops.devices ctrl ON ctrl.id=p.device_id AND ctrl.tenant_id=p.tenant_id AND ctrl.context_id=p.context_id WHERE p.id=$1 AND p.tenant_id=$2 AND p.context_id=$3`,[pointId,session.tenantId,session.contextId])).rows[0];
    if(!point)fail(404,'NOT_FOUND','Passagem não encontrada.');
    const [units,people,cameras]=await Promise.all([
     c.query(`SELECT l.id,s.name FROM community.locations l JOIN ops.spaces s ON s.id=l.id AND s.tenant_id=l.tenant_id AND s.context_id=l.context_id WHERE l.tenant_id=$1 AND l.context_id=$2 AND l.kind IN ('unit','room') AND s.status='active' ORDER BY s.name`,[session.tenantId,session.contextId]),
     c.query(`SELECT DISTINCT p.id,p.name,a.location_id FROM ops.people p JOIN community.assignments a ON a.person_id=p.id AND a.tenant_id=p.tenant_id AND a.context_id=p.context_id WHERE p.tenant_id=$1 AND p.context_id=$2 AND p.status='active' AND a.status='active' AND a.valid_from<=now() AND (a.valid_until IS NULL OR a.valid_until>now()) ORDER BY p.name`,[session.tenantId,session.contextId]),
     c.query(`SELECT d.id,d.name,d.status,true AS lpr_ready FROM ops.devices d JOIN ops.video_lpr_selection s ON s.device_id=d.id AND s.tenant_id=d.tenant_id AND s.context_id=d.context_id AND s.condominium_id=d.condominium_id AND s.selected WHERE d.tenant_id=$1 AND d.context_id=$2 AND d.condominium_id=$3 AND d.kind='camera' AND d.status='online' ORDER BY d.name`,[session.tenantId,session.contextId,point.condominium_id])
    ]);return {point,units:units.rows,people:people.rows,cameras:cameras.rows};
   });send(res,200,result,correlationId);return true;
  }
  if(url.pathname==='/v1/community/video-automation-triggers'){
   requireCommunityManager(session);if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   await requireCommunityEntitlement(session,'access-points',false);const cameraId=url.searchParams.get('cameraId');
   if(!/^[0-9a-f-]{36}$/i.test(cameraId||''))fail(400,'VALIDATION_ERROR','Selecione a câmera.');
   const result=await withTenant(session,async c=>{
    const camera=(await c.query(`SELECT id,name,status,condominium_id FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND kind='camera'`,[cameraId,session.tenantId,session.contextId])).rows[0];
    if(!camera)fail(404,'NOT_FOUND','Câmera não encontrada.');
    const [lpr,rules]=await Promise.all([
     c.query(`SELECT 1 FROM ops.video_lpr_selection WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND device_id=$4 AND selected`,[session.tenantId,session.contextId,camera.condominium_id,cameraId]),
     c.query(`SELECT id,type,name,severity FROM ops.video_intelligence_rules WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND device_id=$4 AND enabled AND type=ANY($5::text[]) ORDER BY name`,[session.tenantId,session.contextId,camera.condominium_id,cameraId,['person_zone','vehicle_zone','motion_zone','loitering','camera_health']])
    ]);
    return {camera,lpr:lpr.rowCount>0,rules:rules.rows};
   });
   send(res,200,result,correlationId);return true;
  }
  if(url.pathname==='/v1/community/vehicle-options'){
   requireCommunityManager(session);if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');await requireCommunityEntitlement(session,'access-points',false);
   const locationId=url.searchParams.get('locationId'),personId=url.searchParams.get('personId');if(!/^[0-9a-f-]{36}$/i.test(locationId||'')||!/^[0-9a-f-]{36}$/i.test(personId||''))fail(400,'VALIDATION_ERROR','Selecione a unidade e a pessoa.');
   const result=await withTenant(session,async c=>{const assigned=await c.query(`SELECT 1 FROM community.assignments a JOIN community.locations l ON l.id=a.location_id AND l.tenant_id=a.tenant_id AND l.context_id=a.context_id JOIN ops.spaces s ON s.id=l.id AND s.tenant_id=l.tenant_id AND s.context_id=l.context_id WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.person_id=$3 AND a.location_id=$4 AND a.status='active' AND a.valid_from<=now() AND (a.valid_until IS NULL OR a.valid_until>now()) AND l.kind IN ('unit','room') AND s.status='active'`,[session.tenantId,session.contextId,personId,locationId]);if(!assigned.rowCount)fail(409,'VEHICLE_OWNER_UNIT_MISMATCH','A pessoa precisa ter vínculo ativo com esta unidade.');const condominiums=await c.query(`SELECT id,name FROM ops.condominiums WHERE tenant_id=$1 AND context_id=$2 AND status='active' ORDER BY name,id`,[session.tenantId,session.contextId]);const vehicles=await c.query(`SELECT v.id,v.plate,v.label,v.enabled,s.name AS "unitName" FROM community.registered_vehicles v JOIN ops.spaces s ON s.id=v.location_id AND s.tenant_id=v.tenant_id AND s.context_id=v.context_id WHERE v.tenant_id=$1 AND v.context_id=$2 AND v.person_id=$3 AND v.location_id=$4 ORDER BY v.created_at DESC`,[session.tenantId,session.contextId,personId,locationId]);return {condominiums:condominiums.rows,vehicles:vehicles.rows};});send(res,200,result,correlationId);return true;
  }
  if(url.pathname==='/v1/community/vehicles'){
   requireCommunityManager(session);await requireCommunityEntitlement(session,'access-points',req.method!=='GET');
   if(req.method==='GET'){
    const condominiumId=url.searchParams.get('condominiumId');if(!/^[0-9a-f-]{36}$/i.test(condominiumId||''))fail(400,'VALIDATION_ERROR','Selecione o condomínio.');
    const items=await withTenant(session,async c=>(await c.query(`SELECT v.id,v.condominium_id,v.plate,v.label,v.location_id,v.person_id,v.enabled,s.name AS unit_name,p.name AS person_name FROM community.registered_vehicles v JOIN ops.spaces s ON s.id=v.location_id AND s.tenant_id=v.tenant_id AND s.context_id=v.context_id JOIN ops.people p ON p.id=v.person_id AND p.tenant_id=v.tenant_id AND p.context_id=v.context_id WHERE v.tenant_id=$1 AND v.context_id=$2 AND v.condominium_id=$3 ORDER BY s.name,p.name,v.plate`,[session.tenantId,session.contextId,condominiumId])).rows);send(res,200,{items},correlationId);return true;
   }
   if(req.method==='POST'){
    sameOrigin(req);const b=await readJson(req),plate=String(b.plate||'').toUpperCase().replace(/[^A-Z0-9]/g,''),label=String(b.label||'Veículo da unidade').trim();if(!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(plate)||label.length<1||label.length>80||!/^[0-9a-f-]{36}$/i.test(b.locationId||'')||!/^[0-9a-f-]{36}$/i.test(b.personId||'')||!/^[0-9a-f-]{36}$/i.test(b.condominiumId||''))fail(400,'VALIDATION_ERROR','Confira placa, unidade, pessoa e condomínio.');
    const saved=await withTenant(session,async c=>{const condo=await c.query(`SELECT id FROM ops.condominiums WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND status='active'`,[b.condominiumId,session.tenantId,session.contextId]);const unit=await c.query(`SELECT l.id FROM community.locations l JOIN ops.spaces s ON s.id=l.id AND s.tenant_id=l.tenant_id AND s.context_id=l.context_id WHERE l.id=$1 AND l.tenant_id=$2 AND l.context_id=$3 AND l.kind IN ('unit','room') AND s.status='active'`,[b.locationId,session.tenantId,session.contextId]);const person=await c.query(`SELECT p.person_kind FROM ops.people p JOIN community.assignments a ON a.person_id=p.id AND a.tenant_id=p.tenant_id AND a.context_id=p.context_id WHERE p.id=$1 AND p.tenant_id=$2 AND p.context_id=$3 AND p.status='active' AND a.location_id=$4 AND a.status='active' AND a.valid_from<=now() AND (a.valid_until IS NULL OR a.valid_until>now())`,[b.personId,session.tenantId,session.contextId,b.locationId]);if(!condo.rowCount)fail(404,'CONDOMINIUM_NOT_FOUND','Condomínio não encontrado neste ambiente.');if(!unit.rowCount||!person.rowCount)fail(400,'VEHICLE_OWNER_UNIT_MISMATCH','A pessoa precisa estar vinculada à unidade selecionada.');const inserted=await c.query(`INSERT INTO community.registered_vehicles(tenant_id,context_id,condominium_id,location_id,person_id,plate,label) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(tenant_id,context_id,condominium_id,plate) DO NOTHING RETURNING id,plate,label,location_id,person_id,enabled`,[session.tenantId,session.contextId,b.condominiumId,b.locationId,b.personId,plate,label]);if(!inserted.rowCount)fail(409,'VEHICLE_PLATE_ALREADY_REGISTERED','Esta placa já está cadastrada neste condomínio. Revise o vínculo existente.');return {vehicle:inserted.rows[0]};});await withTenant(session,c=>audit(c,session,'vehicle.registered','RegisteredVehicle',saved.vehicle.id,correlationId,{plate,locationId:b.locationId,personId:b.personId}));send(res,201,saved,correlationId);return true;
   }
   fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  }
  if(url.pathname==='/v1/community/video-automation-runs'){
   requireCommunityManager(session);if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');await requireCommunityEntitlement(session,'access-points',false);
   const automationId=url.searchParams.get('automationId');if(!/^[0-9a-f-]{36}$/i.test(automationId||''))fail(400,'VALIDATION_ERROR','Automação inválida.');
   const items=await withTenant(session,async c=>{
    const a=(await c.query(`SELECT action_type,trigger_type FROM community.video_access_automations WHERE id=$1 AND tenant_id=$2 AND context_id=$3`,[automationId,session.tenantId,session.contextId])).rows[0];
    if(!a)fail(404,'NOT_FOUND','Automação não encontrada.');
    if(a.action_type==='notify'||a.trigger_type!=='lpr')return (await c.query(`SELECT id,confidence,state,detail,created_at,kind,output_number,controller_device_id FROM community.video_rule_automation_runs WHERE tenant_id=$1 AND context_id=$2 AND automation_id=$3 ORDER BY created_at DESC LIMIT 50`,[session.tenantId,session.contextId,automationId])).rows;
    return (await c.query(`SELECT r.id,r.plate,r.confidence,r.state,r.detail,r.created_at,r.observed_at,r.output_number,controller.name AS controller_name,initiator.name AS initiator_name,v.label AS vehicle_label,l.name AS unit_name,p.name AS person_name FROM community.video_access_automation_runs r LEFT JOIN community.registered_vehicles v ON v.id=r.vehicle_id AND v.tenant_id=r.tenant_id AND v.context_id=r.context_id LEFT JOIN ops.spaces l ON l.id=v.location_id AND l.tenant_id=v.tenant_id AND l.context_id=v.context_id LEFT JOIN ops.people p ON p.id=v.person_id AND p.tenant_id=v.tenant_id AND p.context_id=v.context_id LEFT JOIN ops.devices controller ON controller.id=r.controller_device_id AND controller.tenant_id=r.tenant_id AND controller.context_id=r.context_id LEFT JOIN core.users initiator ON initiator.id=r.initiator_user_id WHERE r.tenant_id=$1 AND r.context_id=$2 AND r.automation_id=$3 ORDER BY r.created_at DESC LIMIT 50`,[session.tenantId,session.contextId,automationId])).rows;
   });send(res,200,{items},correlationId);return true;
  }
  const automationItem=url.pathname.match(/^\/v1\/community\/video-automations\/([0-9a-f-]{36})$/i);
  if(url.pathname==='/v1/community/video-automations'||automationItem){
   requireCommunityManager(session);await requireCommunityEntitlement(session,'access-points',req.method!=='GET');
   if(req.method==='GET'){
    const condominiumId=url.searchParams.get('condominiumId');if(!/^[0-9a-f-]{36}$/i.test(condominiumId||''))fail(400,'VALIDATION_ERROR','Selecione o condomínio.');
    const items=await withTenant(session,async c=>(await c.query(`SELECT a.id,a.name,a.status,a.min_confidence,a.cooldown_seconds,a.access_point_id,a.camera_device_id,a.profile_kinds,a.trigger_type,a.action_type,a.created_at,p.name AS point_name,d.name AS camera_name,coalesce(r1.runs,r2.runs,0)::int AS runs,coalesce(r1.last_state,r2.last_state,'') AS last_state,coalesce(r1.test_match,r2.test_match,false) AS test_match FROM community.video_access_automations a LEFT JOIN community.access_points p ON p.id=a.access_point_id AND p.tenant_id=a.tenant_id AND p.context_id=a.context_id JOIN ops.devices d ON d.id=a.camera_device_id AND d.tenant_id=a.tenant_id AND d.context_id=a.context_id LEFT JOIN LATERAL(SELECT count(*) AS runs,(array_agg(state ORDER BY created_at DESC))[1] AS last_state,bool_or(state='test_match') AS test_match FROM community.video_access_automation_runs WHERE automation_id=a.id AND tenant_id=a.tenant_id AND context_id=a.context_id) r1 ON a.action_type='door-control' AND a.trigger_type='lpr' LEFT JOIN LATERAL(SELECT count(*) AS runs,(array_agg(state ORDER BY created_at DESC))[1] AS last_state,bool_or(state IN ('notified','test_match')) AS test_match FROM community.video_rule_automation_runs WHERE automation_id=a.id AND tenant_id=a.tenant_id AND context_id=a.context_id) r2 ON a.action_type='notify' OR (a.action_type='door-control' AND a.trigger_type<>'lpr') WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.condominium_id=$3 ORDER BY a.created_at DESC`,[session.tenantId,session.contextId,condominiumId])).rows);send(res,200,{items},correlationId);return true;
   }
   sameOrigin(req);
   if(req.method==='POST'&&!automationItem){
    const b=await readJson(req),name=String(b.name||'').trim(),confidence=Number(b.minConfidence??0.92);
    const ruleTypes=['person_zone','vehicle_zone','motion_zone','loitering','camera_health'];
    const actionType=b.actionType==='notify'?'notify':'door-control';
    if(name.length<1||name.length>120||!Number.isFinite(confidence)||confidence<0.5||confidence>1)fail(400,'VALIDATION_ERROR','Informe o nome e a confiança.');
    if(actionType==='door-control'&&(!b.triggerType||b.triggerType==='lpr')){
     const allowedKinds=['resident','visitor','provider'],profileKinds=[...new Set(Array.isArray(b.profileKinds)?b.profileKinds:[])];
     if(confidence<0.8||!profileKinds.length||profileKinds.some(kind=>!allowedKinds.includes(kind)))fail(400,'VALIDATION_ERROR','Informe a confiança e pelo menos um perfil válido.');
     const item=await withTenant(session,async c=>{const point=(await c.query(`SELECT p.id,p.device_id,p.door_number,p.opening_enabled,p.status,ctrl.profile_id,ctrl.condominium_id FROM community.access_points p JOIN ops.devices ctrl ON ctrl.id=p.device_id AND ctrl.tenant_id=p.tenant_id AND ctrl.context_id=p.context_id WHERE p.id=$1 AND p.tenant_id=$2 AND p.context_id=$3`,[b.accessPointId,session.tenantId,session.contextId])).rows[0];if(!point||point.condominium_id!==b.condominiumId||!point.opening_enabled||point.status!=='active')fail(409,'ACCESS_POINT_NOT_READY','Configure e habilite o equipamento e a saída desta passagem primeiro.');const profile=deviceProfileById(point.profile_id);if(profile?.status!=='ready'||!profile.features?.includes('door-control'))fail(409,'DEVICE_NOT_HOMOLOGATED','Equipamento sem abertura homologada.');const lpr=await c.query(`SELECT 1 FROM ops.video_lpr_selection s JOIN ops.devices cam ON cam.id=s.device_id AND cam.tenant_id=s.tenant_id AND cam.context_id=s.context_id WHERE s.tenant_id=$1 AND s.context_id=$2 AND s.condominium_id=$3 AND s.device_id=$4 AND s.selected AND cam.kind='camera' AND cam.status='online'`,[session.tenantId,session.contextId,b.condominiumId,b.cameraDeviceId]);if(!lpr.rowCount)fail(409,'LPR_CAMERA_NOT_SELECTED','Escolha uma câmera online com LPR ativo.');return c.query(`INSERT INTO community.video_access_automations(tenant_id,context_id,condominium_id,access_point_id,camera_device_id,name,min_confidence,created_by,profile_kinds,trigger_type,action_type) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::text[],'lpr','door-control') RETURNING *`,[session.tenantId,session.contextId,b.condominiumId,b.accessPointId,b.cameraDeviceId,name,confidence,session.userId,profileKinds]);});
     await withTenant(session,c=>audit(c,session,'video.access_automation.created','VideoAccessAutomation',item.rows[0].id,correlationId,{status:'test',profileKinds,triggerType:'lpr',actionType:'door-control'}));
     send(res,201,item.rows[0],correlationId);return true;
    }
    if(actionType==='door-control'){
     const ruleTriggerType=ruleTypes.includes(b.triggerType)?b.triggerType:null;
     if(!ruleTriggerType||!/^[0-9a-f-]{36}$/i.test(b.accessPointId||''))fail(400,'VALIDATION_ERROR','Selecione a câmera, a inteligência e o acionamento.');
     const item=await withTenant(session,async c=>{
      const point=(await c.query(`SELECT p.id,p.device_id,p.door_number,p.opening_enabled,p.status,ctrl.profile_id,ctrl.condominium_id FROM community.access_points p JOIN ops.devices ctrl ON ctrl.id=p.device_id AND ctrl.tenant_id=p.tenant_id AND ctrl.context_id=p.context_id WHERE p.id=$1 AND p.tenant_id=$2 AND p.context_id=$3`,[b.accessPointId,session.tenantId,session.contextId])).rows[0];
      if(!point||point.condominium_id!==b.condominiumId||!point.opening_enabled||point.status!=='active')fail(409,'ACCESS_POINT_NOT_READY','Configure e habilite o equipamento e a saída desta passagem primeiro.');
      const profile=deviceProfileById(point.profile_id);if(profile?.status!=='ready'||!profile.features?.includes('door-control'))fail(409,'DEVICE_NOT_HOMOLOGATED','Equipamento sem abertura homologada.');
      const rule=await c.query(`SELECT 1 FROM ops.video_intelligence_rules WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND device_id=$4 AND type=$5 AND enabled`,[session.tenantId,session.contextId,b.condominiumId,b.cameraDeviceId,ruleTriggerType]);
      if(!rule.rowCount)fail(409,'RULE_NOT_ENABLED','Esta câmera não tem essa inteligência habilitada.');
      return c.query(`INSERT INTO community.video_access_automations(tenant_id,context_id,condominium_id,access_point_id,camera_device_id,name,min_confidence,created_by,trigger_type,action_type) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'door-control') RETURNING *`,[session.tenantId,session.contextId,b.condominiumId,b.accessPointId,b.cameraDeviceId,name,confidence,session.userId,ruleTriggerType]);
     });
     await withTenant(session,c=>audit(c,session,'video.access_automation.created','VideoAccessAutomation',item.rows[0].id,correlationId,{status:'test',triggerType:ruleTypes.includes(b.triggerType)?b.triggerType:null,actionType:'door-control'}));
     send(res,201,item.rows[0],correlationId);return true;
    }
    const triggerType=ruleTypes.includes(b.triggerType)?b.triggerType:null;
    if(!triggerType||!/^[0-9a-f-]{36}$/i.test(b.cameraDeviceId||'')||!/^[0-9a-f-]{36}$/i.test(b.condominiumId||''))fail(400,'VALIDATION_ERROR','Selecione a câmera, a inteligência e o condomínio.');
    const item=await withTenant(session,async c=>{
     const rule=await c.query(`SELECT 1 FROM ops.video_intelligence_rules WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND device_id=$4 AND type=$5 AND enabled`,[session.tenantId,session.contextId,b.condominiumId,b.cameraDeviceId,triggerType]);
     if(!rule.rowCount)fail(409,'RULE_NOT_ENABLED','Esta câmera não tem essa inteligência habilitada.');
     return c.query(`INSERT INTO community.video_access_automations(tenant_id,context_id,condominium_id,camera_device_id,name,min_confidence,created_by,trigger_type,action_type) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'notify') RETURNING *`,[session.tenantId,session.contextId,b.condominiumId,b.cameraDeviceId,name,confidence,session.userId,triggerType]);
    });
    await withTenant(session,c=>audit(c,session,'video.access_automation.created','VideoAccessAutomation',item.rows[0].id,correlationId,{status:'test',triggerType,actionType:'notify'}));
    send(res,201,item.rows[0],correlationId);return true;
   }
   if(req.method==='PATCH'&&automationItem){const b=await readJson(req),status=b.status;if(!['active','paused','test'].includes(status))fail(400,'VALIDATION_ERROR','Estado inválido.');const item=await withTenant(session,async c=>{const a=(await c.query(`SELECT * FROM community.video_access_automations WHERE id=$1 AND tenant_id=$2 AND context_id=$3 FOR UPDATE`,[automationItem[1],session.tenantId,session.contextId])).rows[0];if(!a)fail(404,'NOT_FOUND','Automação não encontrada.');if(status==='active'){
 if(a.action_type==='door-control'&&a.trigger_type==='lpr'){
  const p=(await c.query(`SELECT p.opening_enabled,p.status,ctrl.profile_id FROM community.access_points p JOIN ops.devices ctrl ON ctrl.id=p.device_id AND ctrl.tenant_id=p.tenant_id AND ctrl.context_id=p.context_id WHERE p.id=$1 AND p.tenant_id=$2 AND p.context_id=$3`,[a.access_point_id,session.tenantId,session.contextId])).rows[0];const profile=p&&deviceProfileById(p.profile_id);if(!p||!p.opening_enabled||p.status!=='active'||profile?.status!=='ready'||!profile.features?.includes('door-control'))fail(409,'AUTOMATION_REVALIDATION_REQUIRED','O equipamento ou a saída desta passagem mudou ou não está pronta.');const lpr=await c.query(`SELECT 1 FROM ops.video_lpr_selection s JOIN ops.devices cam ON cam.id=s.device_id AND cam.tenant_id=s.tenant_id AND cam.context_id=s.context_id WHERE s.tenant_id=$1 AND s.context_id=$2 AND s.condominium_id=$3 AND s.device_id=$4 AND s.selected AND cam.status='online'`,[session.tenantId,session.contextId,a.condominium_id,a.camera_device_id]);const dryRun=await c.query(`SELECT 1 FROM community.video_access_automation_runs r JOIN community.video_access_automations a ON a.id=r.automation_id AND a.tenant_id=r.tenant_id AND a.context_id=r.context_id JOIN community.registered_vehicles v ON v.id=r.vehicle_id AND v.tenant_id=r.tenant_id AND v.context_id=r.context_id AND v.enabled JOIN ops.people person ON person.id=v.person_id AND person.tenant_id=v.tenant_id AND person.context_id=v.context_id AND person.person_kind=ANY(a.profile_kinds) JOIN community.assignments assignment ON assignment.tenant_id=v.tenant_id AND assignment.context_id=v.context_id AND assignment.person_id=v.person_id AND assignment.location_id=v.location_id AND assignment.status='active' AND assignment.valid_from<=now() AND (assignment.valid_until IS NULL OR assignment.valid_until>now()) WHERE r.tenant_id=$1 AND r.context_id=$2 AND r.automation_id=$3 AND r.state='test_match' LIMIT 1`,[session.tenantId,session.contextId,a.id]);if(!lpr.rowCount||!dryRun.rowCount)fail(409,'AUTOMATION_TEST_REQUIRED','Registre uma correspondência autorizada no modo de teste e confirme que o LPR está ativo antes de ativar.');
 } else if(a.action_type==='door-control'){
  const p=(await c.query(`SELECT p.opening_enabled,p.status,ctrl.profile_id FROM community.access_points p JOIN ops.devices ctrl ON ctrl.id=p.device_id AND ctrl.tenant_id=p.tenant_id AND ctrl.context_id=p.context_id WHERE p.id=$1 AND p.tenant_id=$2 AND p.context_id=$3`,[a.access_point_id,session.tenantId,session.contextId])).rows[0];const profile=p&&deviceProfileById(p.profile_id);if(!p||!p.opening_enabled||p.status!=='active'||profile?.status!=='ready'||!profile.features?.includes('door-control'))fail(409,'AUTOMATION_REVALIDATION_REQUIRED','O equipamento ou a saída desta passagem mudou ou não está pronta.');
  const rule=await c.query(`SELECT 1 FROM ops.video_intelligence_rules WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND device_id=$4 AND type=$5 AND enabled`,[session.tenantId,session.contextId,a.condominium_id,a.camera_device_id,a.trigger_type]);
  const testMatch=await c.query(`SELECT 1 FROM community.video_rule_automation_runs WHERE tenant_id=$1 AND context_id=$2 AND automation_id=$3 AND state='test_match' LIMIT 1`,[session.tenantId,session.contextId,a.id]);
  if(!rule.rowCount||!testMatch.rowCount)fail(409,'AUTOMATION_TEST_REQUIRED','Aguarde um disparo de teste bem-sucedido e confirme que a regra está habilitada antes de ativar.');
 } else {
  const rule=await c.query(`SELECT 1 FROM ops.video_intelligence_rules WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND device_id=$4 AND type=$5 AND enabled`,[session.tenantId,session.contextId,a.condominium_id,a.camera_device_id,a.trigger_type]);
  const notified=await c.query(`SELECT 1 FROM community.video_rule_automation_runs WHERE tenant_id=$1 AND context_id=$2 AND automation_id=$3 AND state='notified' LIMIT 1`,[session.tenantId,session.contextId,a.id]);
  if(!rule.rowCount||!notified.rowCount)fail(409,'AUTOMATION_TEST_REQUIRED','Aguarde um disparo de teste bem-sucedido e confirme que a regra está habilitada antes de ativar.');
 }
}return c.query(`UPDATE community.video_access_automations SET status=$1,activated_by=CASE WHEN $1='active' THEN $2 ELSE activated_by END,updated_at=now() WHERE id=$3 AND tenant_id=$4 AND context_id=$5 RETURNING *`,[status,session.userId,a.id,session.tenantId,session.contextId]);});await withTenant(session,c=>audit(c,session,'video.access_automation.status_changed','VideoAccessAutomation',automationItem[1],correlationId,{status}));send(res,200,item.rows[0],correlationId);return true;}
   if(req.method==='DELETE'&&automationItem){
    const removed=await withTenant(session,async c=>{const a=(await c.query(`DELETE FROM community.video_access_automations WHERE id=$1 AND tenant_id=$2 AND context_id=$3 RETURNING name,status,trigger_type,action_type`,[automationItem[1],session.tenantId,session.contextId])).rows[0];if(!a)fail(404,'NOT_FOUND','Automação não encontrada.');return a;});
    await withTenant(session,c=>audit(c,session,'video.access_automation.deleted','VideoAccessAutomation',automationItem[1],correlationId,{name:removed.name,status:removed.status,triggerType:removed.trigger_type,actionType:removed.action_type}));
    send(res,200,{removed:true},correlationId);return true;
   }
   fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  }
  const pointUpdate=url.pathname.match(/^\/v1\/community\/access-points\/([0-9a-f-]{36})$/i);
  if(pointUpdate){
   requireCommunityManager(session);
   if(req.method==='DELETE'){
    await requireCommunityEntitlement(session,'access-points',true);sameOrigin(req);
    const pointId=pointUpdate[1],body=await readJson(req).catch(()=>({})),force=body?.force===true;
    let removed;
    try{
     removed=await withTenant(session,async c=>{
      if(force){
       await c.query(`DELETE FROM community.access_authorizations WHERE access_point_id=$1 AND tenant_id=$2 AND context_id=$3`,[pointId,session.tenantId,session.contextId]);
       await c.query(`DELETE FROM community.location_access_points WHERE access_point_id=$1 AND tenant_id=$2 AND context_id=$3`,[pointId,session.tenantId,session.contextId]);
       await c.query(`DELETE FROM community.manager_open_attempts WHERE access_point_id=$1 AND tenant_id=$2 AND context_id=$3`,[pointId,session.tenantId,session.contextId]);
       await c.query(`DELETE FROM community.remote_open_attempts WHERE access_point_id=$1 AND tenant_id=$2 AND context_id=$3`,[pointId,session.tenantId,session.contextId]);
       await c.query(`DELETE FROM community.policies WHERE access_point_id=$1 AND tenant_id=$2 AND context_id=$3`,[pointId,session.tenantId,session.contextId]);
      }
      const p=(await c.query(`DELETE FROM community.access_points WHERE id=$1 AND tenant_id=$2 AND context_id=$3 RETURNING name`,[pointId,session.tenantId,session.contextId])).rows[0];
      if(!p)fail(404,'NOT_FOUND','Passagem não encontrada.');
      return p;
     });
    }catch(error){
     if(error.code==='23503'){
      const counts=await withTenant(session,async c=>(await c.query(`SELECT
        (SELECT count(*) FROM community.manager_open_attempts WHERE access_point_id=$1 AND tenant_id=$2 AND context_id=$3) AS open_attempts,
        (SELECT count(*) FROM community.remote_open_attempts WHERE access_point_id=$1 AND tenant_id=$2 AND context_id=$3) AS remote_attempts,
        (SELECT count(*) FROM community.access_authorizations WHERE access_point_id=$1 AND tenant_id=$2 AND context_id=$3) AS authorizations,
        (SELECT count(*) FROM community.policies WHERE access_point_id=$1 AND tenant_id=$2 AND context_id=$3) AS policies,
        (SELECT count(*) FROM community.location_access_points WHERE access_point_id=$1 AND tenant_id=$2 AND context_id=$3) AS location_links
       `,[pointId,session.tenantId,session.contextId])).rows[0]);
      const parts=[];
      if(Number(counts.open_attempts))parts.push(`${counts.open_attempts} tentativa(s) de abertura`);
      if(Number(counts.remote_attempts))parts.push(`${counts.remote_attempts} tentativa(s) remota(s)`);
      if(Number(counts.authorizations))parts.push(`${counts.authorizations} autorização(ões)`);
      if(Number(counts.policies))parts.push(`${counts.policies} política(s) de permissão`);
      if(Number(counts.location_links))parts.push(`${counts.location_links} vínculo(s) de espaço`);
      fail(409,'ACCESS_POINT_IN_USE',`Esta passagem tem ${parts.join(', ')||'histórico'} vinculado. Apagar tudo junto com a passagem?`);
     }
     throw error;
    }
    await withTenant(session,c=>audit(c,session,force?'community.access_point.force_deleted':'community.access_point.deleted','CommunityAccessPoint',pointId,correlationId,{name:removed.name,force}));
    send(res,200,{removed:true},correlationId);return true;
   }
   if(req.method!=='PATCH')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   await requireCommunityEntitlement(session,'access-points',true);sameOrigin(req);
   const input=await readJson(req),pointId=pointUpdate[1];
   const outcome=await withTenant(session,c=>idempotent(c,req,session,'community.access_point.configure',{pointId,input},async()=>{
    const result=await configureCommunityAccessPoint(c,session,input,pointId,deviceProfileById);
    await audit(c,session,'community.access_point.configured','CommunityAccessPoint',pointId,correlationId,{openingEnabled:result.opening_enabled});
    return {status:200,body:result};
   }));
   send(res,outcome.status,outcome.body,correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return true;
  }
  const spaceUpdate=url.pathname.match(/^\/v1\/community\/spaces\/([0-9a-f-]{36})$/i);
  if(spaceUpdate){
   requireCommunityManager(session);
   if(req.method!=='PATCH')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   await requireCommunityEntitlement(session,'spaces',true);sameOrigin(req);
   const input=await readJson(req),spaceId=spaceUpdate[1];let outcome;
   try{
    outcome=await withTenant(session,c=>idempotent(c,req,session,'community.space.configure',{spaceId,input},async()=>{
     const result=await configureCommunitySpace(c,session,input,spaceId);
     await audit(c,session,'community.space.configured','Community',spaceId,correlationId,{});
     return {status:200,body:result};
    }));
   }catch(error){
    if(error.code==='23503'||error.code==='23514')fail(409,'COMMUNITY_SPACE_CONFLICT','Confira o espaço superior e os limites das reservas existentes.');
    throw error;
   }
   send(res,outcome.status,outcome.body,correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return true;
  }
  const reservation=url.pathname.match(/^\/v1\/community\/reservations(?:\/([0-9a-f-]{36})\/confirm)?$/i);
  if(reservation){
   requireCommunityManager(session);
   await requireCommunityEntitlement(session,'reservations',req.method!=='GET');
   if(req.method==='GET'&&!reservation[1]){
    const items=await withTenant(session,async c=>(await c.query(`SELECT r.id,r.starts_at,r.ends_at,r.people_count,r.status,p.name AS person_name,s.name AS location_name FROM community.reservations r JOIN ops.people p ON p.id=r.person_id AND p.tenant_id=r.tenant_id AND p.context_id=r.context_id JOIN ops.spaces s ON s.id=r.location_id AND s.tenant_id=r.tenant_id AND s.context_id=r.context_id WHERE r.tenant_id=$1 AND r.context_id=$2 ORDER BY r.starts_at DESC LIMIT 200`,[session.tenantId,session.contextId])).rows);
    send(res,200,{items},correlationId);return true;
   }
   if(req.method!=='POST'||!reservation[1])fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   sameOrigin(req);const reservationId=reservation[1];
   const outcome=await withTenant(session,c=>idempotent(c,req,session,'community.reservation.confirm',{reservationId},async()=>{
    const result=await confirmCommunityReservation(c,session,reservationId,clock());
    await audit(c,session,'community.reservation.confirmed','CommunityReservation',result.id,correlationId,{});
    return {status:200,body:result};
   }));
   send(res,outcome.status,outcome.body,correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return true;
  }
  if(url.pathname==='/v1/community/visits'){
   requireCommunityManager(session);
   if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
   await requireCommunityEntitlement(session,'visits',false);
   const items=await withTenant(session,async c=>(await c.query(`SELECT v.id,v.visitor_name,v.starts_at,v.ends_at,v.status,s.name AS location_name,p.name AS responsible_name FROM community.visits v JOIN ops.spaces s ON s.id=v.location_id AND s.tenant_id=v.tenant_id AND s.context_id=v.context_id JOIN ops.people p ON p.id=v.responsible_person_id AND p.tenant_id=v.tenant_id AND p.context_id=v.context_id WHERE v.tenant_id=$1 AND v.context_id=$2 ORDER BY v.starts_at DESC LIMIT 200`,[session.tenantId,session.contextId])).rows);
   send(res,200,{items},correlationId);return true;
  }
  const match=/^\/v1\/community\/(spaces|roles|access-points|assignments|policies)$/.exec(url.pathname);
  if(!match)return false;
  requireCommunityManager(session); // Also applies to idempotent replays.
  if(!['GET','POST'].includes(req.method))fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  const resource=match[1],route=routes[resource];
  await requireCommunityEntitlement(session,resource,req.method==='POST');
  if(req.method==='GET'){
   const items=await withTenant(session,async c=>(await c.query(queries[resource],[session.tenantId,session.contextId])).rows);
   send(res,200,{items},correlationId);return true;
  }
  sameOrigin(req);
  const input=await readJson(req);
  // Resource-level rights are not sufficient: a reservation rule must not
  // authorize the manager to configure door-opening or invitation rules.
  if(resource==='policies'){
   fail(403,'PERSON_PERMISSIONS_ONLY','Configure as permissões no cadastro da pessoa.');
   if(!['enter','remote_open','invite','reserve'].includes(input.action))fail(400,'VALIDATION_ERROR','Ação de regra inválida.');
   await requireCommunityEntitlement(session,`policy.${input.action}`,true);
  }
  if(resource==='assignments'&&input.canInvite===true)await requireCommunityEntitlement(session,'assignment.invite',true);
  let outcome;
  try{
   outcome=await withTenant(session,c=>idempotent(c,req,session,`community.${resource}.create`,input,async()=>{
    const result=await route.create(c,session,input,randomUUID());
    await audit(c,session,`community.${route.action}`,'Community',result.id,correlationId,{resource});
    return {status:201,body:result};
   }));
  }catch(error){
   if(error.code==='23505')fail(409,'COMMUNITY_CONFLICT','Já existe um registro com esses dados.');
   if(error.code==='23503')fail(400,'COMMUNITY_REFERENCE_INVALID','Um dos vínculos não pertence a este espaço.');
   throw error;
  }
  send(res,outcome.status,outcome.body,correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return true;
 };
}
