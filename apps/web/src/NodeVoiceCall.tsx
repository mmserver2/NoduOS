import {useEffect,useRef,useState} from 'react';
import {UserAgent,Registerer,RegistererState,SessionState,Web,Inviter} from './vendor/sip.js';
import './nodevoice.css';
import './nodevoice-desk.css';
import './nodevoice-unified.css';
import './nodevoice-call-clean.css';

type VoiceConfig={available:boolean;enabled?:boolean;mode?:'desk'|'resident';unitName:string;username:string;password:string;sipDomain:string;websocketPath:string;porterExtension?:string;residentTargets?:{extension:string;unitName:string}[];deskTargets?:{extension:string;unitName:string}[];turnConfigured?:boolean};
export function NodeVoiceCall({token,visible=false}:{token:string;visible?:boolean}){
 const [config,setConfig]=useState<VoiceConfig|null>(null),[status,setStatus]=useState('Pronto para conectar'),[incoming,setIncoming]=useState(false),[connected,setConnected]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[muted,setMuted]=useState(false),[speakerHint,setSpeakerHint]=useState(false),[audioStats,setAudioStats]=useState({ice:'Aguardando',sent:0,received:0,playback:'Aguardando áudio'});
 const ua=useRef<any>(null),starting=useRef(false),session=useRef<any>(null),audio=useRef<HTMLAudioElement|null>(null),context=useRef<AudioContext|null>(null),ring=useRef<ReturnType<typeof setInterval>|null>(null),statsTimer=useRef<ReturnType<typeof setInterval>|null>(null),alive=useRef(true);
 const currentToken=useRef(token),ice=useRef<RTCIceServer[]>([]);currentToken.current=token;
 function stopRing(){if(ring.current)clearInterval(ring.current);ring.current=null;}
 function beep(){const c=context.current;if(!c||c.state!=='running')return;const o=c.createOscillator(),g=c.createGain();o.frequency.value=440;g.gain.value=0.05;o.connect(g);g.connect(c.destination);o.start();o.stop(c.currentTime+0.3);}
 async function loadIce(){
  if(!config?.turnConfigured)return;
  const response=await fetch('/api/v1/portal/voice/ice',{headers:{authorization:'Bearer '+currentToken.current},credentials:'include',cache:'no-store'});
  if(!response.ok)throw Error('Não foi possível preparar a rota de áudio segura.');
  const data=await response.json();
  if(!Array.isArray(data.iceServers))throw Error('Configuração de áudio indisponível.');
  ice.current=data.iceServers;
 }
 function mediaIceConfiguration(previous:any={}){
  const servers=ice.current||[];
  // Mobile networks often establish SIP while private media candidates are
  // unreachable. Prefer the authenticated TURN relay when it is available.
  const hasTurn=servers.some((server:any)=>{
   const urls=Array.isArray(server?.urls)?server.urls:[server?.urls];
   return urls.some((url:any)=>/^turns?:/i.test(String(url||'')));
  });
  return {...previous,iceServers:servers,...(hasTurn?{iceTransportPolicy:'relay'}:{})};
 }
 function attachRemoteAudio(pc:any){
  if(!pc||!audio.current)return;
  const sync=()=>{
   const tracks=pc.getReceivers().map((receiver:RTCRtpReceiver)=>receiver.track).filter((track:MediaStreamTrack)=>track?.kind==='audio');
   if(!tracks.length)return;
   const stream=new MediaStream(tracks);
   if(audio.current){audio.current.srcObject=stream;audio.current.muted=false;void audio.current.play().then(()=>{if(alive.current)setAudioStats(value=>({...value,playback:'Som reproduzindo'}));}).catch(()=>{if(alive.current){setAudioStats(value=>({...value,playback:'Toque em Liberar som'}));setError('A chamada conectou, mas o aparelho bloqueou a reprodução. Toque em Liberar som.');}});}
  };
  pc.addEventListener?.('track',sync);
  sync();
  if(statsTimer.current)clearInterval(statsTimer.current);
  const poll=async()=>{
   try{
    const report=await pc.getStats();let sent=0,received=0;
    report.forEach((item:any)=>{if(item.type==='outbound-rtp'&&item.kind==='audio'&&!item.isRemote)sent+=item.packetsSent||0;if(item.type==='inbound-rtp'&&item.kind==='audio'&&!item.isRemote)received+=item.packetsReceived||0;});
    if(alive.current)setAudioStats(value=>({...value,ice:pc.iceConnectionState||pc.connectionState||'—',sent,received,playback:audio.current?.paused?'Toque em Liberar som':'Som reproduzindo'}));
   }catch{if(alive.current)setAudioStats(value=>({...value,ice:pc.iceConnectionState||'Indisponível'}));}
  };
  void poll();statsTimer.current=setInterval(()=>void poll(),1000);
 }
 function setMicrophone(enabled:boolean){
  const pc=session.current?.sessionDescriptionHandler?.peerConnection;
  let found=false;pc?.getSenders?.().forEach((sender:RTCRtpSender)=>{if(sender.track?.kind==='audio'){sender.track.enabled=enabled;found=true;}});
  if(!found){setError('O microfone ainda não foi ligado à chamada. Encerre e tente novamente.');return;}
  setMuted(!enabled);
 }
 async function unlockAudio(){
  try{await context.current?.resume();if(!audio.current?.srcObject)throw Error('O outro lado ainda não enviou áudio.');await audio.current.play();setSpeakerHint(false);setAudioStats(value=>({...value,playback:'Som reproduzindo'}));setError('');}
  catch(e){setSpeakerHint(true);setError(e instanceof Error&&e.message.includes('ainda não enviou')?e.message:'O som ainda não foi liberado. Toque novamente; no iPhone, confira também a saída de áudio do sistema.');}
 }
 async function chooseAudioOutput(){
  const mediaDevices=navigator.mediaDevices as any;
  try{
   if(typeof mediaDevices?.selectAudioOutput==='function'&&typeof (audio.current as any)?.setSinkId==='function'){
    const device=await mediaDevices.selectAudioOutput();await (audio.current as any).setSinkId(device.deviceId);setSpeakerHint(false);setError('');
   }else{setSpeakerHint(true);setError('Este aparelho não permite trocar a saída pelo portal. Use o seletor de áudio do sistema (alto-falante, fone ou Bluetooth).');}
  }catch(e){if((e as any)?.name!=='NotAllowedError')setError('Não foi possível alterar a saída. Use o seletor de áudio do sistema.');}
 }
 function stopAudioStats(){if(statsTimer.current)clearInterval(statsTimer.current);statsTimer.current=null;setAudioStats({ice:'Aguardando',sent:0,received:0,playback:'Aguardando áudio'});}
 async function stop(){stopRing();stopAudioStats();const active=session.current;session.current=null;try{if(active?.state===SessionState.Established)await active.bye();else if(active?.state===SessionState.Initial)await active.reject();}catch{}const agent=ua.current;ua.current=null;await agent?.stop().catch(()=>{});if(alive.current){setConnected(false);setIncoming(false);setStatus('Interfone desativado');}}
 useEffect(()=>{let valid=true;fetch('/api/v1/portal/voice',{headers:{authorization:'Bearer '+token},credentials:'include',cache:'no-store'}).then(async r=>{if(!r.ok)throw Error('Interfonia indisponível');return r.json();}).then(data=>{if(valid){setConfig(data);if(!data.available)void stop();}}).catch(()=>{if(valid){setConfig(null);void stop();}});return()=>{valid=false;};},[token]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;void stop();void context.current?.close();};},[]);
 async function saveEnabled(enabled:boolean){
  const response=await fetch('/api/v1/portal/voice/preference',{method:'POST',headers:{authorization:'Bearer '+currentToken.current,'content-type':'application/json','x-noduos-csrf':'1'},credentials:'include',body:JSON.stringify({enabled})});
  if(!response.ok)throw Error('Não foi possível salvar a preferência do interfone.');
  setConfig(value=>value?{...value,enabled}:value);
 }
 async function start(save=true){
  // Saving enabled updates config and triggers the auto-start effect below.
  // Keep a synchronous single-flight lock so manual and automatic starts
  // cannot register the same SIP extension twice on this device.
  if(!config?.available||ua.current||starting.current)return;starting.current=true;setBusy(true);setError('');
  try{
   if(save)await saveEnabled(true);
   await loadIce();
   if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw Error('Abra o NodeOS por HTTPS confiável para usar o interfone.');
   const permission=await navigator.mediaDevices.getUserMedia({audio:true,video:false});permission.getTracks().forEach(t=>t.stop());
   context.current??=new AudioContext();if(save)await context.current.resume();else void context.current.resume().catch(()=>{});
   const uri=UserAgent.makeURI('sip:'+config.username+'@'+config.sipDomain);if(!uri)throw Error('Ramal inválido.');
   let registrationTimer=0,registered=false;
   const agent=new UserAgent({uri,authorizationUsername:config.username,authorizationPassword:config.password,logLevel:'error',transportOptions:{server:'wss://'+location.host+config.websocketPath},sessionDescriptionHandlerFactory:(s:any,options:any)=>Web.defaultSessionDescriptionHandlerFactory()(s,{...options,peerConnectionConfiguration:mediaIceConfiguration(options?.peerConnectionConfiguration)}),delegate:{
    onConnect:()=>{if(alive.current&&!registered)setStatus('Autenticando ramal…');},
    onDisconnect:()=>{if(registrationTimer)window.clearTimeout(registrationTimer);if(alive.current){if(ua.current===agent)ua.current=null;setConnected(false);setBusy(false);setStatus('Interfone desconectado');setError('O ramal não confirmou o registro. Tente ativar novamente.');}},
    onInvite:(invitation:any)=>{
     if(session.current){void invitation.reject({statusCode:486});return;}
     session.current=invitation;setIncoming(true);setStatus('Chamada da entrada');beep();ring.current=setInterval(beep,1200);
     invitation.stateChange.addListener((state:any)=>{
      if(!alive.current)return;
      if(state===SessionState.Established){stopRing();setIncoming(false);setMuted(false);setStatus('Em chamada');attachRemoteAudio(invitation.sessionDescriptionHandler?.peerConnection);}
       if(state===SessionState.Terminated){stopRing();stopAudioStats();if(session.current===invitation)session.current=null;setIncoming(false);setMuted(false);if(audio.current)audio.current.srcObject=null;setStatus('Interfone conectado');}
     });
    }
   }});
   ua.current=agent;const registerer=new Registerer(agent,{expires:180});
   registerer.stateChange.addListener((state:any)=>{const isRegistered=state===RegistererState.Registered;if(isRegistered){registered=true;if(registrationTimer)window.clearTimeout(registrationTimer);}if(alive.current){setConnected(isRegistered);if(!session.current)setStatus(isRegistered?'Interfone conectado':'Interfone sem registro');}});
   let timeoutId=0;const timeout=new Promise((_,reject)=>{timeoutId=window.setTimeout(()=>reject(new Error('O interfone não respondeu em 12 segundos. Tente novamente.')),12000);});
   try{await Promise.race([agent.start(),timeout]);}finally{window.clearTimeout(timeoutId);}await registerer.register();setStatus('Autenticando ramal…');
   if(!registered)registrationTimer=window.setTimeout(()=>{if(!registered&&ua.current===agent){ua.current=null;void agent.stop().catch(()=>{});if(alive.current){setConnected(false);setBusy(false);setStatus('Registro não confirmado');setError('O servidor de interfonia não confirmou este ramal em tempo hábil. Tente novamente.');}}},10000);
  }catch(e){setError(e instanceof Error?e.message:'Não foi possível conectar o interfone.');await stop();}finally{starting.current=false;if(alive.current)setBusy(false);}
 }
 async function disableDevice(){try{await saveEnabled(false);await stop();}catch(e){setError(e instanceof Error?e.message:'Não foi possível desativar o interfone.');}}
 useEffect(()=>{if(!config?.available||!config.enabled||ua.current)return;void start(false);},[config]);
 async function accept(){
  setError('');
  const invitation=session.current;
  if(!invitation||invitation.state!==SessionState.Initial){setError('Esta chamada não está mais disponível.');return;}
  stopRing();setBusy(true);setStatus('Atendendo…');
  // The invite must be answered immediately. TURN credentials are loaded when
  // the phone registers; fetching them here can outlive the caller's ring
  // timeout and rejecting in catch used to drop otherwise valid calls.
  void context.current?.resume().catch(()=>{});
  try{
   await invitation.accept({sessionDescriptionHandlerOptions:{constraints:{audio:true,video:false}}});
  }catch(e){
   const stillRinging=session.current===invitation&&invitation.state===SessionState.Initial;
   setError(e instanceof Error?e.message:'Não foi possível ativar o microfone. Confira a permissão e toque em Atender novamente.');
   if(stillRinging){setStatus('Chamada recebida');beep();ring.current=setInterval(beep,1200);}
   // Do not reject automatically: only the user's Recusar button may decline
   // an incoming call. A permission/media error should leave it retryable.
  }finally{setBusy(false);}
 }
 async function end(){stopRing();const s=session.current;if(!s)return;try{if(s.state===SessionState.Established)await s.bye();else if(s instanceof Inviter)await s.cancel();else await s.reject({statusCode:486});}catch{setError('A chamada já foi encerrada.');}finally{stopAudioStats();}}
 async function call(extension:string,label:string){
  if(!ua.current||!connected||session.current){setError('Aguarde o ramal ficar conectado antes de chamar.');return;}
  setBusy(true);setError('');
  try{
   if(config?.turnConfigured)await loadIce();
   const target=UserAgent.makeURI('sip:'+extension+'@'+config?.sipDomain);if(!target)throw Error('Destino inválido.');
   const invitation=new Inviter(ua.current,target,{sessionDescriptionHandlerOptions:{constraints:{audio:true,video:false}}});
   session.current=invitation;setStatus('Chamando '+label+'…');
   let answered=false;
   invitation.stateChange.addListener((state:any)=>{if(!alive.current)return;if(state===SessionState.Established){answered=true;setMuted(false);setStatus('Em chamada com '+label);attachRemoteAudio(invitation.sessionDescriptionHandler?.peerConnection);}if(state===SessionState.Terminated){stopAudioStats();if(session.current===invitation)session.current=null;setMuted(false);if(audio.current)audio.current.srcObject=null;setStatus('Interfone conectado');if(!answered)setError(label+' está sem ramal ativo neste momento. Peça para abrir o portal e ativar o interfone.');}});
   await invitation.invite();
  }catch(e){session.current=null;setError(e instanceof Error?e.message:'Não foi possível iniciar a chamada.');setStatus('Interfone conectado');}finally{setBusy(false);}
 }
 if(!config?.available)return null;
 const desk=config.mode==='desk';
 const icon=(kind:'phone'|'end'|'person'|'building'|'mute'|'speaker')=>{
  const paths={phone:<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.1 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.4 2.8a2 2 0 0 1-.6 1.7L7.6 9.5a16 16 0 0 0 6.9 6.9l1.3-1.3a2 2 0 0 1 1.7-.6l2.8.4a2 2 0 0 1 1.7 2Z"/>,end:<path d="M3 15c5.4-4.8 12.6-4.8 18 0l-2.4 3-3-1v-2a13.5 13.5 0 0 0-7.2 0v2l-3 1Z"/>,person:<><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,building:<><path d="M4 21V5l8-3 8 3v16M2 21h20M9 21v-5h6v5"/><path d="M8 8h.01M12 8h.01M16 8h.01M8 12h.01M12 12h.01M16 12h.01"/></>,mute:<><path d="M12 2a3 3 0 0 0-3 3v5a3 3 0 0 0 5.2 2.1"/><path d="M15 9.5V5a3 3 0 0 0-.4-1.5M6 10a6 6 0 0 0 9.7 4.7M12 19v3M8 22h8M3 3l18 18"/></>,speaker:<><path d="M4 10v4h4l5 4V6L8 10H4Z"/><path d="M16 9.5a4 4 0 0 1 0 5M19 7a7 7 0 0 1 0 10"/></>};
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[kind]}</svg>;
 };
 const onCall=!!session.current;
 const callView=<section className="nvc-call" aria-label="Chamada de interfonia"><p className="nvc-call-caption">{incoming?'Chamada recebida':status}</p><span className="nvc-avatar nvc-avatar-large">{icon(desk?'person':'building')}</span><h2>{incoming?(desk?'Chamada recebida':'Portaria'):(desk?status.replace(/^Chamando |^Em chamada com /,'').replace(/…$/,''):'Portaria')}</h2><p className="nvc-call-sub">{incoming?'Interfonia NodeOS':'Áudio pelo interfone'}</p>{!incoming&&<><div className="nvc-call-tools" aria-label="Controles da chamada"><button className={'nvc-tool '+(muted?'is-active':'')} onClick={()=>setMicrophone(muted)} aria-pressed={muted} aria-label={muted?'Ativar microfone':'Silenciar microfone'}>{icon('mute')}<span>{muted?'Ativar mic':'Silenciar'}</span></button><button className={'nvc-tool '+(audioStats.playback==='Som reproduzindo'?'is-active':'')} onClick={()=>void unlockAudio()} aria-label="Liberar som da chamada">{icon('speaker')}<span>{audioStats.playback==='Som reproduzindo'?'Som ativo':'Liberar som'}</span></button><button className={'nvc-tool '+(speakerHint?'is-active':'')} onClick={()=>void chooseAudioOutput()} aria-pressed={speakerHint} aria-label="Escolher saída de áudio">{icon('speaker')}<span>Saída</span></button></div><div className="nvc-audio-diagnostics" role="status" aria-live="polite"><span><i className={audioStats.sent?'is-live':''}/>RTP enviado {audioStats.sent?'sim':'não'}</span><span><i className={audioStats.received?'is-live':''}/>RTP recebido {audioStats.received?'sim':'não'}</span><span>{audioStats.ice==='connected'||audioStats.ice==='completed'?'Mídia conectada':'Mídia '+audioStats.ice}</span><small>Som: {audioStats.playback} · pacotes enviados {audioStats.sent} · recebidos {audioStats.received}</small></div></>}<div className="nvc-call-actions">{incoming&&<button className="nvc-round nvc-answer" disabled={busy} onClick={()=>void accept()} aria-label="Atender chamada">{icon('phone')}<span>Atender</span></button>}<button className="nvc-round nvc-end" onClick={()=>void end()} aria-label={incoming?'Recusar chamada':'Encerrar chamada'}>{icon('end')}<span>{incoming?'Recusar':'Encerrar'}</span></button></div></section>;
 return <><audio ref={audio} autoPlay playsInline/>{visible&&<section className="nvc-shell" aria-label="Interfonia"><header className="nvc-header"><div><p>COMUNICAÇÃO</p><h1>Interfone<span>.</span></h1></div><span className={'nvc-state '+(connected?'is-online':'')}><i/>{connected?'Conectado':busy?'Conectando':'Desconectado'}</span></header>{error&&<p className="nodevoice-error" role="alert">{error}</p>}{onCall?callView:<><div className="nvc-identity"><span className="nvc-avatar">{icon(desk?'building':'person')}</span><div><small>{desk?'CENTRAL':'SEU RAMAL'}</small><strong>{desk?'Portaria':config.unitName}</strong><p role="status" aria-live="polite">{status}</p></div>{!ua.current?<button className="nvc-toggle" disabled={busy} onClick={()=>void start()}>{busy?'Conectando…':'Ativar'}</button>:<button className="nvc-toggle nvc-toggle-off" disabled={busy} onClick={()=>void disableDevice()}>Desativar</button>}</div><div className="nvc-list-heading"><h2>{desk?'Unidades':'Contatos'}</h2><span>{desk?(config.deskTargets||[]).length+' disponíveis':'Seu espaço'}</span></div>{desk?(config.deskTargets?.length?<div className="nvc-contacts">{config.deskTargets.map(target=><button className="nvc-contact" key={target.extension} disabled={!connected||busy} onClick={()=>void call(target.extension,target.unitName)}><span className="nvc-contact-avatar">{icon('building')}</span><span className="nvc-contact-name"><strong>{target.unitName}</strong><small>Ramal {target.extension}</small></span><span className="nvc-contact-action" aria-label={'Ligar para '+target.unitName}>{icon('phone')}</span></button>)}</div>:<p className="nvc-empty">Nenhuma unidade disponível.</p>):config.porterExtension?<div className="nvc-contacts"><button className="nvc-contact" disabled={!connected||busy} onClick={()=>void call(config.porterExtension||'7000','portaria')}><span className="nvc-contact-avatar">{icon('building')}</span><span className="nvc-contact-name"><strong>Portaria</strong><small>Equipe do seu espaço</small></span><span className="nvc-contact-action">{icon('phone')}</span></button>{(config.residentTargets||[]).map(target=><button className="nvc-contact" key={target.extension} disabled={!connected||busy} onClick={()=>void call(target.extension,target.unitName)}><span className="nvc-contact-avatar">{icon('building')}</span><span className="nvc-contact-name"><strong>{target.unitName}</strong><small>Ramal {target.extension}</small></span><span className="nvc-contact-action" aria-label={'Ligar para '+target.unitName}>{icon('phone')}</span></button>)}</div>:<p className="nvc-empty">Nenhum contato disponível.</p>}<p className="nvc-foot">Mantenha o portal aberto para receber chamadas.</p></>}</section>}{incoming&&!visible&&<div className="nodevoice-incoming" role="dialog" aria-modal="true" aria-label="Chamada recebida">{callView}</div>}</>;
}
