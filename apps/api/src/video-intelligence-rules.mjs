const TYPES=new Set(['person_zone','vehicle_zone','motion_zone','line_crossing','loitering','camera_health','parking_occupancy']);
const SEVERITIES=new Set(['low','medium','high','critical']);
const STATES=new Set(['new','acknowledged','resolved']);

function object(value,name){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error(`${name} inválido`);
  return value;
}
function number(value,name,min,max){
  if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw new Error(`${name} inválido`);
  return value;
}
function points(value,name,min=3){
  if(!Array.isArray(value)||value.length<min||value.length>32)throw new Error(`${name} inválido`);
  return value.map((point)=>{
    const item=object(point,name);
    return {x:number(item.x,`${name}.x`,0,100),y:number(item.y,`${name}.y`,0,100)};
  });
}
function grid(value){
  const item=object(value,'Malha');
  if(item.type!=='grid'||!Number.isInteger(item.columns)||!Number.isInteger(item.rows)||item.columns<2||item.columns>64||item.rows<2||item.rows>64||!Array.isArray(item.cells)||!item.cells.length)throw new Error('Malha inválida');
  const total=item.columns*item.rows;
  const cells=[...new Set(item.cells.map(cell=>number(cell,'Malha.célula',0,total-1)))].sort((a,b)=>a-b);
  return {type:'grid',columns:item.columns,rows:item.rows,cells};
}

export function validateVideoRule(input){
  const body=object(input,'Regra');
  if(typeof body.type!=='string'||!TYPES.has(body.type))throw new Error('Tipo de inteligência inválido');
  if(typeof body.name!=='string'||!body.name.trim()||body.name.trim().length>120)throw new Error('Nome inválido');
  if(typeof body.deviceId!=='string'||!/^[0-9a-f-]{36}$/i.test(body.deviceId))throw new Error('Câmera inválida');
  if(typeof body.enabled!=='boolean')throw new Error('Estado inválido');
  if(typeof body.severity!=='string'||!SEVERITIES.has(body.severity))throw new Error('Severidade inválida');
  const cooldownSeconds=Number(body.cooldownSeconds);
  if(!Number.isInteger(cooldownSeconds)||cooldownSeconds<5||cooldownSeconds>86400)throw new Error('Intervalo de repetição inválido');
  const configuration=object(body.configuration||{},'Configuração');
  const normalized={};
  if (configuration.announce !== undefined && typeof configuration.announce !== 'boolean') throw new Error('Aviso sonoro inválido');
  if (configuration.announcement !== undefined && (typeof configuration.announcement !== 'string' || configuration.announcement.length > 180)) throw new Error('Mensagem de aviso inválida');
  if (configuration.announce !== undefined) normalized.announce=configuration.announce;
  if (configuration.announcement !== undefined) normalized.announcement=configuration.announcement.trim();
  if(body.type==='person_zone'||body.type==='vehicle_zone'||body.type==='motion_zone'||body.type==='loitering'||body.type==='parking_occupancy'){
    if(configuration.grid!==undefined)normalized.grid=grid(configuration.grid);
    else normalized.zone=points(configuration.zone,'Área');
  }
  if(body.type==='motion_zone'){
    const minMotionPercent=Number(configuration.minMotionPercent??2);
    if(!Number.isFinite(minMotionPercent)||minMotionPercent<0.1||minMotionPercent>50)throw new Error('Sensibilidade de movimento inválida');
    normalized.minMotionPercent=minMotionPercent;
  }
  if(body.type==='line_crossing'){
    // Accepts the current multi-line shape and the original single-line shape
    // (configuration.line/.direction) so older callers/data keep working.
    const rawLines=Array.isArray(configuration.lines)?configuration.lines:(configuration.line!==undefined?[{line:configuration.line,direction:configuration.direction}]:null);
    if(!rawLines||!rawLines.length||rawLines.length>8)throw new Error('Linhas de cruzamento inválidas');
    normalized.lines=rawLines.map(entry=>{
      const item=object(entry,'Linha');
      const line=points(item.line,'Linha',2);
      if(line.length!==2)throw new Error('Linha inválida');
      if(item.direction!==undefined&&!['both','a_to_b','b_to_a'].includes(item.direction))throw new Error('Direção inválida');
      return {line,direction:item.direction||'both'};
    });
  }
  if(body.type==='loitering'){
    const dwellSeconds=Number(configuration.dwellSeconds);
    if(!Number.isInteger(dwellSeconds)||dwellSeconds<10||dwellSeconds>86400)throw new Error('Tempo de permanência inválido');
    normalized.dwellSeconds=dwellSeconds;
  }
  if(body.type==='camera_health'){
    const noFrameSeconds=Number(configuration.noFrameSeconds||60);
    if(!Number.isInteger(noFrameSeconds)||noFrameSeconds<15||noFrameSeconds>3600)throw new Error('Limite de quadros inválido');
    normalized.noFrameSeconds=noFrameSeconds;
    normalized.detectDark=configuration.detectDark===true;
    normalized.detectSceneChange=configuration.detectSceneChange===true;
  }
  const schedule=body.schedule===undefined?{}:object(body.schedule,'Agenda');
  if (schedule.enabled !== undefined && typeof schedule.enabled !== 'boolean') throw new Error('Agenda inválida');
  if (schedule.enabled === true) {
    const validTime=value=>typeof value==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
    if (!validTime(schedule.start) || !validTime(schedule.end) || schedule.start===schedule.end) throw new Error('Horário da agenda inválido');
  }
  if (schedule.days !== undefined && (!Array.isArray(schedule.days) || !schedule.days.length || schedule.days.some(day=>!Number.isInteger(day)||day<0||day>6))) throw new Error('Dias da agenda inválidos');
  return {type:body.type,name:body.name.trim(),deviceId:body.deviceId.toLowerCase(),enabled:body.enabled,severity:body.severity,cooldownSeconds,configuration:normalized,schedule};
}

export function validateVideoIncident(input){
  const body=object(input,'Ocorrência');
  if(typeof body.id!=='string'||!/^[0-9a-f-]{36}$/i.test(body.id))throw new Error('Identificador inválido');
  if(typeof body.ruleId!=='string'||!/^[0-9a-f-]{36}$/i.test(body.ruleId))throw new Error('Regra inválida');
  if(typeof body.deviceId!=='string'||!/^[0-9a-f-]{36}$/i.test(body.deviceId))throw new Error('Câmera inválida');
  if(typeof body.kind!=='string'||!TYPES.has(body.kind)||body.kind==='parking_occupancy')throw new Error('Tipo de ocorrência inválido');
  if(body.subjectType!==null&&body.subjectType!==undefined&&!['person','vehicle','camera'].includes(body.subjectType))throw new Error('Objeto inválido');
  if(typeof body.observedAt!=='string'||Number.isNaN(Date.parse(body.observedAt)))throw new Error('Data inválida');
  const confidence=body.confidence===undefined?null:number(body.confidence,'Confiança',0,1);
  const metadata=body.metadata===undefined?{}:object(body.metadata,'Detalhes');
  return {id:body.id.toLowerCase(),ruleId:body.ruleId.toLowerCase(),deviceId:body.deviceId.toLowerCase(),kind:body.kind,subjectType:body.subjectType||null,confidence,observedAt:new Date(body.observedAt).toISOString(),metadata};
}

export function validIncidentState(value){return STATES.has(value);}
