// Mantem a captura dos canais de gravador que alimentam a analise de video, sem depender de navegador aberto.
// Publica o canal principal como vision_cam_<id> no go2rtc do processador (somente aliases proprios) e renova o
// lease do receptor. Cameras IP convencionais nao passam por aqui.
const OWN_PREFIX='rtsp://127.0.0.1:';
export function createAnalysisKeeper({query,sources,lprBase=process.env.NODUOS_LPR_GO2RTC_API||'http://127.0.0.1:19841',fetchImpl=fetch,log=()=>{},now=Date.now,everyMs=60000}){
 const state=new Map(),held=new Map(); // held: cameraId -> consumerId
 let timer=null,running=false;
 const alias=id=>'vision_cam_'+id.replaceAll('-','');
 const owned=url=>typeof url==='string'&&url.startsWith(OWN_PREFIX)&&url.includes('/devices/NV');
 async function lprStreams(){try{const r=await fetchImpl(lprBase+'/api/streams',{signal:AbortSignal.timeout(4000)});if(!r.ok)return null;return await r.json();}catch{return null;}}
 async function lprCall(method,params){const u=new URL(lprBase+'/api/streams');for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);const r=await fetchImpl(u,{method,signal:AbortSignal.timeout(6000)});if(!r.ok&&!(method==='DELETE'&&r.status===404))throw new Error('LPR_MEDIA_'+r.status);}
 async function cycle(){
  const targets=(await query('SELECT core.recorder_analysis_targets() AS data')).rows[0].data||[];
  const wanted=new Map(targets.map(t=>[t.cameraId,t]));
  const streams=await lprStreams();
  for(const t of targets){
   const info={cameraId:t.cameraId,recorderId:t.recorderId,channel:t.channel,sourceKey:t.sourceKey,enabled:true};
   try{
    const lease=await sources.acquire(null,info,'main',{id:'analysis:system:'+t.cameraId,kind:'analysis',ttlMs:180000});
    held.set(t.cameraId,lease.leaseId);
    if(!streams)throw Object.assign(new Error('O processador de vídeo (go2rtc) está indisponível.'),{status:503});
    const current=streams[alias(t.cameraId)]?.producers?.some(p=>p.url===lease.url);
    if(!current)await lprCall('PUT',{name:alias(t.cameraId),src:lease.url});
    state.set(t.cameraId,{state:'feeding',message:'Vídeo do canal enviado ao processador.',at:now()});
   }catch(e){state.set(t.cameraId,{state:'error',message:e?.status?e.message:'Falha ao alimentar o processador.',at:now()});log({level:'warn',event:'analysis_feed_failed',cameraId:t.cameraId,code:e?.code||'FEED'});}
  }
  for(const [cameraId,id] of [...held])if(!wanted.has(cameraId)){await sources.release(id);held.delete(cameraId);state.delete(cameraId);}
  if(streams)for(const [name,s] of Object.entries(streams)){
   const m=/^vision_cam_([0-9a-f]{32})$/.exec(name);if(!m)continue;
   const id=`${m[1].slice(0,8)}-${m[1].slice(8,12)}-${m[1].slice(12,16)}-${m[1].slice(16,20)}-${m[1].slice(20)}`;
   if(!wanted.has(id)&&(s.producers||[]).some(p=>owned(p.url)))await lprCall('DELETE',{src:name}).catch(()=>{});
  }
 }
 const run=()=>{if(running)return;running=true;cycle().catch(e=>log({level:'error',event:'analysis_keeper_failed',code:e?.code||'KEEPER'})).finally(()=>{running=false;});};
 return {start(){timer=setInterval(run,everyMs);timer.unref?.();setTimeout(run,5000).unref?.();},stop(){clearInterval(timer);},cycle,state:id=>state.get(id)||null};
}
