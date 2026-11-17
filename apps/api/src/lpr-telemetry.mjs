const n=(value,max=Number.MAX_SAFE_INTEGER)=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max?value:null;
const label=(value,max=100)=>typeof value==='string'?value.slice(0,max):'';
const percent=value=>n(value,100);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function validateLprTelemetry(v){
 if(!v||typeof v!=='object'||!v.cpu||!v.memory)throw new Error('invalid telemetry');
 const cpu={model:label(v.cpu.model,160)||'Não identificado',cores:n(v.cpu.cores,4096),usedPercent:percent(v.cpu.usedPercent),load:[]};
 const memory={totalBytes:n(v.memory.totalBytes),usedBytes:n(v.memory.usedBytes),usedPercent:percent(v.memory.usedPercent),swapTotalBytes:null,swapUsedBytes:null};
 if(cpu.cores===null||memory.totalBytes===null||memory.usedBytes===null||memory.usedBytes>memory.totalBytes)throw new Error('invalid telemetry');
 const disks=(Array.isArray(v.disks)?v.disks:[]).slice(0,12).map(d=>({mount:label(d.mount,80),totalBytes:n(d.totalBytes),availableBytes:n(d.availableBytes),usedPercent:percent(d.usedPercent)})).filter(d=>d.mount&&d.totalBytes!==null&&d.availableBytes!==null&&d.availableBytes<=d.totalBytes);
 const network=(Array.isArray(v.network)?v.network:[]).slice(0,16).map(d=>({name:label(d.name,80),ipv4:(Array.isArray(d.ipv4)?d.ipv4:[]).filter(x=>typeof x==='string'&&/^(\d{1,3}\.){3}\d{1,3}$/.test(x)).slice(0,8),rxBytes:n(d.rxBytes),txBytes:n(d.txBytes),rxErrors:n(d.rxErrors),txErrors:n(d.txErrors)})).filter(d=>d.name);
 const candidate=x=>x&&typeof x==='object'&&n(x.x,1)!==null&&n(x.y,1)!==null&&n(x.width,1)!==null&&n(x.height,1)!==null&&n(x.confidence,1)!==null?{x:n(x.x,1),y:n(x.y,1),width:n(x.width,1),height:n(x.height,1),confidence:n(x.confidence,1)}:null;
 const quality=x=>x&&typeof x==='object'&&['main','economy','fallback'].includes(x.mode)?{width:n(x.width,16384),height:n(x.height,16384),mode:x.mode}:null;
 const cameras=(Array.isArray(v.worker?.cameras)?v.worker.cameras:[]).slice(0,256).filter(x=>x&&uuid(x.id)&&['starting','processing','stalled'].includes(x.state)).map(x=>({id:x.id.toLowerCase(),state:x.state,lastFrameAgeSeconds:x.lastFrameAgeSeconds===null?null:n(x.lastFrameAgeSeconds,86400),processedFrames:n(x.processedFrames,Number.MAX_SAFE_INTEGER),candidates:n(x.candidates,Number.MAX_SAFE_INTEGER),ocr:n(x.ocr,Number.MAX_SAFE_INTEGER),confirmed:n(x.confirmed,Number.MAX_SAFE_INTEGER),latestCandidate:candidate(x.latestCandidate),quality:quality(x.quality),parking:(Array.isArray(x.parking)?x.parking:[]).slice(0,128).filter(p=>p&&uuid(p.ruleId)&&['free','occupied','unknown'].includes(p.state)).map(p=>({ruleId:p.ruleId.toLowerCase(),state:p.state,revision:typeof p.revision==='string'&&p.revision.length<=40?p.revision:null}))})).filter(x=>x.processedFrames!==null&&(x.state!=='processing'||x.lastFrameAgeSeconds!==null));
 return {host:label(v.host,80)||'Windows',uptimeSeconds:n(v.uptimeSeconds),cpu,memory,disks,network,gpus:(Array.isArray(v.gpus)?v.gpus:[]).slice(0,8).map(x=>({name:label(x.name,160)})).filter(x=>x.name),worker:{selectedCameras:n(v.worker?.selectedCameras,256),pendingEvents:n(v.worker?.pendingEvents,100000),cameras}};
}
export function cameraProcessingStates(entries,agentIds,cameraIds,now=Date.now()){
 const allowed=new Set(cameraIds.map(id=>id.toLowerCase())), result=new Map();
 for(const agentId of agentIds){const item=entries.get(agentId);if(!item||now-item.at>90000||item.at>now)continue;
  for(const camera of item.payload?.worker?.cameras||[]){
   if(!allowed.has(camera.id))continue;
   const age=camera.lastFrameAgeSeconds===null?null:camera.lastFrameAgeSeconds+(now-item.at)/1000;
   const state=camera.state==='processing'&&age!==null&&age>30?'stalled':camera.state;
   const previous=result.get(camera.id);if(!previous||item.at>previous.at)result.set(camera.id,{state,at:item.at,camera:{...camera,lastFrameAgeSeconds:age}});
  }
 }
 return Object.fromEntries([...result].map(([id,value])=>[id,{state:value.state,processedFrames:value.camera.processedFrames,candidates:value.camera.candidates,ocr:value.camera.ocr,confirmed:value.camera.confirmed,lastFrameAgeSeconds:value.camera.lastFrameAgeSeconds,latestCandidate:value.camera.latestCandidate,quality:value.camera.quality,parking:value.state==='processing'&&now-value.at<=15000&&value.camera.lastFrameAgeSeconds<=30?value.camera.parking:[]}]));
}
export function lprServerSnapshot(entries,now=Date.now()){
 const latest=[...entries.values()].sort((a,b)=>b.at-a.at)[0];
 if(!latest)return {name:'NodeOS LPR',status:'unconfigured',reason:'Aguardando telemetria do processador LPR.'};
 if(now-latest.at>90000)return {name:'NodeOS LPR',status:'unavailable',reason:'O processador não enviou uma leitura recente.',sampledAt:new Date(latest.at).toISOString()};
 return {name:'NodeOS LPR',status:'online',sampledAt:new Date(latest.at).toISOString(),...latest.payload};
}
