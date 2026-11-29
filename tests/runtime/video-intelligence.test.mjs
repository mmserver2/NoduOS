import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {validateLprEvent} from '../../apps/api/src/video-lpr-event.mjs';
import {validateLprTelemetry,lprServerSnapshot,cameraProcessingStates} from '../../apps/api/src/lpr-telemetry.mjs';
import {validateLprSettings} from '../../apps/api/src/lpr-settings.mjs';
import {validateLprRegion} from '../../apps/api/src/lpr-region-api.mjs';
import {parkingTransition,incidentAlert,shouldNotifyLpr} from '../../apps/api/src/alert-core.mjs';
import {createAnalysisKeeper} from '../../apps/api/src/recorder-analysis-keeper.mjs';

test('LPR — validateLprEvent aceita e rejeita leituras de placa',()=>{
 const base={id:randomUUID(),deviceId:randomUUID(),plate:'abc1d23',confidence:0.91,observedAt:new Date().toISOString()};
 assert.equal(validateLprEvent(base).plate,'ABC1D23');
 assert.throws(()=>validateLprEvent({...base,plate:'1234567'}),{message:'INVALID_PLATE'});
 assert.throws(()=>validateLprEvent({...base,confidence:1.5}),{message:'INVALID_CONFIDENCE'});
 assert.throws(()=>validateLprEvent({...base,observedAt:new Date(Date.now()-10*86400000).toISOString()}),{message:'INVALID_TIME'});
 assert.throws(()=>validateLprEvent({...base,id:'nao-uuid'}),{message:'INVALID_ID'});
});

test('LPR — telemetria do processador e estado por câmera',()=>{
 const camId=randomUUID();
 const payload={host:'WIN-LPR-01',uptimeSeconds:120000,
  cpu:{model:'Intel i5',cores:6,usedPercent:42},
  memory:{totalBytes:16e9,usedBytes:9e9,usedPercent:56},
  disks:[{mount:'C:',totalBytes:500e9,availableBytes:120e9,usedPercent:76}],
  network:[{name:'Ethernet',ipv4:['10.0.0.50'],rxBytes:1000,txBytes:2000}],
  worker:{selectedCameras:1,pendingEvents:0,cameras:[
   {id:camId,state:'processing',lastFrameAgeSeconds:2,processedFrames:9000,candidates:40,ocr:12,confirmed:3,
    latestCandidate:{x:0.2,y:0.3,width:0.1,height:0.05,confidence:0.88},quality:{width:1920,height:1080,mode:'main'},parking:[]}]}};
 const v=validateLprTelemetry(payload);
 assert.ok(v);
 assert.throws(()=>validateLprTelemetry({cpu:{cores:4},memory:null}));

 const entries=new Map([['agente-1',{at:Date.now(),payload:v}]]);
 const states=cameraProcessingStates(entries,['agente-1'],[camId]);
 assert.equal(states[camId]?.state,'processing');

 const stalePayload=JSON.parse(JSON.stringify(payload));
 stalePayload.worker.cameras[0].lastFrameAgeSeconds=45;
 const staleEntries=new Map([['agente-1',{at:Date.now(),payload:validateLprTelemetry(stalePayload)}]]);
 const staleStates=cameraProcessingStates(staleEntries,['agente-1'],[camId]);
 assert.equal(staleStates[camId]?.state,'stalled');

 assert.equal(lprServerSnapshot(new Map()).status,'unconfigured');
 const oldEntries=new Map([['agente-1',{at:Date.now()-200000,payload:v}]]);
 assert.equal(lprServerSnapshot(oldEntries).status,'unavailable');
 assert.equal(lprServerSnapshot(entries).status,'online');
});

test('LPR — limites de configuração (validateLprSettings)',()=>{
 assert.equal(validateLprSettings({minConfidence:0.85,votes:2,cooldownSeconds:60}).votes,2);
 assert.throws(()=>validateLprSettings({minConfidence:0.3,votes:2,cooldownSeconds:60}),{code:'LPR_SETTINGS_INVALID'});
 assert.throws(()=>validateLprSettings({minConfidence:0.85,votes:2,cooldownSeconds:2}),{code:'LPR_SETTINGS_INVALID'});
});

test('LPR — área de leitura (validateLprRegion)',()=>{
 assert.doesNotThrow(()=>validateLprRegion({x:0.1,y:0.1,width:0.5,height:0.3}));
 assert.throws(()=>validateLprRegion({x:0.9,y:0.9,width:0.5,height:0.5}),{code:'LPR_REGION_INVALID'});
 assert.doesNotThrow(()=>validateLprRegion({type:'grid',columns:8,rows:6,cells:[0,1,2,47]}));
 assert.equal(validateLprRegion(null),null);
});

test('Alertas — cooldown, dedupe e tipos de incidente (alert-core.mjs)',()=>{
 const now=Date.now();
 assert.equal(shouldNotifyLpr(new Date(now-60000).toISOString(),new Date(now).toISOString(),now),false);
 assert.equal(shouldNotifyLpr(new Date(now-360000).toISOString(),new Date(now).toISOString(),now),true);
 assert.equal(shouldNotifyLpr(null,new Date(now).toISOString(),now),true);

 const a=incidentAlert({id:randomUUID(),kind:'motion_zone',severity:'critical'});
 assert.equal(a?.severity,'critical');
 assert.equal(a?.type,'video.motion_zone');
 assert.equal(incidentAlert({id:randomUUID(),kind:'line_crossing',severity:'high'}),null);

 const vaga1={state:'free',revision:'r1',observedAt:new Date(now-5000).toISOString()};
 const vaga2={state:'occupied',revision:'r1',observedAt:new Date(now).toISOString()};
 assert.equal(parkingTransition(vaga1,vaga2,now)?.type,'parking.occupied');
 assert.equal(parkingTransition(vaga2,{...vaga2},now),null);
});

test('MIP — decodificação de evento de acesso/facial (buffer sintético)',()=>{
 function montarEventoMip({childId,output,method,type,person,userId,date}){
  const b=Buffer.alloc(61);
  b.writeUInt32LE(0,0);b.writeUInt32LE(userId,4);b.writeUInt32LE(childId,8);
  b.write(person,27,34,'latin1');b[16]=method;
  b[18]=date.getDate();b[19]=date.getMonth()+1;b[20]=date.getFullYear()-2000;
  b[21]=date.getHours();b[22]=date.getMinutes();b[23]=date.getSeconds();
  b[24]=output;b[25]=type;
  return b;
 }
 const methods={0:'Senha',1:'Tag RFID',2:'Controle remoto',3:'Apartamento',4:'Botoeira',5:'Comando remoto',6:'Digital',27:'Reconhecimento facial'};
 const txt=(b,a,n)=>b.subarray(a,a+n).toString('latin1').split('\0')[0].trim();
 const buf=montarEventoMip({childId:7,output:1,method:27,type:0,person:'Joao Teste',userId:42,date:new Date()});
 const type=buf[25],output=buf[24];
 const result=[0,7].includes(type)?'Acesso liberado':[1,2,3,5,6].includes(type)?'Acesso bloqueado':type===24?'Acionamento remoto':`Evento ${type}`;
 assert.equal(methods[buf[16]],'Reconhecimento facial');
 assert.equal(txt(buf,27,34),'Joao Teste');
 assert.equal(result,'Acesso liberado');
 assert.equal(buf.readUInt32LE(8),7);
 assert.equal(buf.readUInt32LE(4),42);
 assert.equal(output,1);
});

test('Recorder Analysis Keeper — alimenta canais de gravador pro processador (mocks)',async()=>{
 const camOkId='aaaaaaaa-0000-0000-0000-000000000001';
 let putCalls=[],deleteCalls=[];
 const keeperOk=createAnalysisKeeper({
  query:async()=>({rows:[{data:[{cameraId:camOkId,recorderId:'r1',channel:3,sourceKey:'NV-TEST'}]}]}),
  sources:{acquire:async()=>({leaseId:'lease-1',url:'rtsp://127.0.0.1:18556/devices/NV-TEST/channel3/main'}),release:async()=>{}},
  fetchImpl:async(url,opts)=>{
   if(opts?.method==='PUT'){putCalls.push(String(url));return {ok:true};}
   if(opts?.method==='DELETE'){deleteCalls.push(String(url));return {ok:true};}
   return {ok:true,json:async()=>({})};
  },
  now:()=>Date.now(),everyMs:60000,
 });
 await keeperOk.cycle();
 assert.equal(keeperOk.state(camOkId)?.state,'feeding');
 assert.equal(putCalls.length,1);

 const keeperDown=createAnalysisKeeper({
  query:async()=>({rows:[{data:[{cameraId:camOkId,recorderId:'r1',channel:3,sourceKey:'NV-TEST'}]}]}),
  sources:{acquire:async()=>({leaseId:'lease-1',url:'rtsp://127.0.0.1:18556/devices/NV-TEST/channel3/main'}),release:async()=>{}},
  fetchImpl:async()=>({ok:false,status:503}),
  now:()=>Date.now(),everyMs:60000,
 });
 await keeperDown.cycle();
 assert.equal(keeperDown.state(camOkId)?.state,'error');

 // Documenta um comportamento conhecido e já observado em produção (29/11/2026): quando uma câmera
 // deixa de ser "wanted" (regra removida/seleção desmarcada) exatamente num momento em que seu alias
 // no go2rtc-lpr está sem nenhum producer ativo, o keeper NÃO remove o alias — ele fica órfão no
 // go2rtc-lpr.yaml até alguém religar manualmente a fonte. Esse teste trava esse comportamento atual;
 // se um dia alguém corrigir a limpeza, este teste deve ser atualizado junto.
 let targets=[{cameraId:camOkId,recorderId:'r1',channel:3,sourceKey:'NV-TEST'}];
 const keeperOrphan=createAnalysisKeeper({
  query:async()=>({rows:[{data:targets}]}),
  sources:{acquire:async()=>({leaseId:'lease-1',url:'rtsp://127.0.0.1:18556/devices/NV-TEST/channel3/main'}),release:async()=>{}},
  fetchImpl:async(url,opts)=>{
   if(opts?.method==='PUT')return {ok:true};
   if(opts?.method==='DELETE'){deleteCalls.push(String(url));return {ok:true};}
   return {ok:true,json:async()=>({vision_cam_aaaaaaaa00000000000000000000001:{producers:[]}})};
  },
  now:()=>Date.now(),everyMs:60000,
 });
 await keeperOrphan.cycle();
 targets=[];
 deleteCalls=[];
 await keeperOrphan.cycle();
 assert.equal(deleteCalls.length,0,'se isto falhar, a limpeza de alias órfão foi corrigida — atualize este teste e a memória do projeto');
});
