import {useEffect,useRef,useState} from 'react';
import Hls from 'hls.js';
import {AppIcon} from './AppIcon.js';

export interface CameraPreview {name:string;playlistUrl:string;statusUrl:string;expiresAt:number}
export function InlineCameraPreview({preview,onClose,onLiveChange,onFailure}:{preview:CameraPreview;onClose:()=>void;onLiveChange?:(live:boolean)=>void;onFailure?:()=>void}){
 const ref=useRef<HTMLVideoElement>(null);
 const [state,setState]=useState({phase:'starting',message:'Conectando à câmera…',bitrate:0});
 const [playing,setPlaying]=useState(false),[needsPlay,setNeedsPlay]=useState(false),[hasPlayed,setHasPlayed]=useState(false);
 useEffect(()=>{
  let active=true,terminal=false,sourceStarted=false,hls:Hls|undefined,poll:number|undefined,retry:number|undefined,watchdog:number|undefined;
  let lastProgressAt=Date.now(),lastPosition=0,wasPlaying=false;
  const controller=new AbortController(),video=ref.current;
  setState({phase:'starting',message:'Conectando à câmera…',bitrate:0});setPlaying(false);setNeedsPlay(false);setHasPlayed(false);
  const stop=()=>{terminal=true;onLiveChange?.(false);window.clearTimeout(retry);hls?.stopLoad();if(video)video.pause();};
  const fail=(message:string)=>{if(!active||terminal)return;setState({phase:'failed',message,bitrate:0});stop();onFailure?.();};
  const refresh=async()=>{
   if(!active||terminal)return;
   if(Date.now()>=preview.expiresAt){fail('Sessão de vídeo expirada.');return;}
   try{
    const response=await fetch(preview.statusUrl,{cache:'no-store',signal:controller.signal});
    if(!active||terminal)return;
    if(response.status===404){fail('Sessão de vídeo encerrada.');return;}
    if(response.ok){const result=await response.json();if(!active||terminal)return;if(result.state==='failed'){fail(result.message||'A transmissão foi interrompida.');return;}setState({phase:result.state||'starting',message:result.message||'Conectando à câmera…',bitrate:Number(result.bitrateKbps)||0});if(result.state==='ready'&&!sourceStarted){sourceStarted=true;if(hls)hls.loadSource(preview.playlistUrl);else if(video?.canPlayType('application/vnd.apple.mpegurl')){video.src=preview.playlistUrl;play();}}}
   }catch{if(active&&!terminal)setState(value=>({...value,message:'Verificando a conexão de vídeo…'}));}
   if(active&&!terminal)poll=window.setTimeout(()=>void refresh(),2000);
  };
  const play=()=>{void video?.play().catch(()=>{if(active)setNeedsPlay(true);});};
  if(video&&Hls.isSupported()){
   hls=new Hls({lowLatencyMode:false,liveSyncDurationCount:5,liveMaxLatencyDurationCount:10,maxLiveSyncPlaybackRate:1.1,maxBufferLength:18,backBufferLength:10,manifestLoadingMaxRetry:12,manifestLoadingRetryDelay:500,levelLoadingMaxRetry:12,levelLoadingRetryDelay:500});
   hls.attachMedia(video);hls.on(Hls.Events.MANIFEST_PARSED,play);
   hls.on(Hls.Events.ERROR,(_,data)=>{if(!active||terminal||!data.fatal)return;if(data.type===Hls.ErrorTypes.NETWORK_ERROR){window.clearTimeout(retry);retry=window.setTimeout(()=>{if(active&&!terminal)hls?.startLoad(-1);},1000);}else if(data.type===Hls.ErrorTypes.MEDIA_ERROR)hls?.recoverMediaError();else fail('Não foi possível reproduzir o vídeo.');});
  }else if(video?.canPlayType('application/vnd.apple.mpegurl')){/* Wait until the server has produced the first segment. */}
  else fail('Este navegador não suporta a prévia de vídeo.');
  watchdog=window.setInterval(()=>{if(!active||terminal||!video)return;const position=video.currentTime;if(position>lastPosition+0.05){lastPosition=position;lastProgressAt=Date.now();}if(!video.paused&&wasPlaying&&Date.now()-lastProgressAt>12000)fail('O vídeo parou de avançar. Reconectando…');},2000);
  const playingListener=()=>{wasPlaying=true;lastProgressAt=Date.now();};
  video?.addEventListener('playing',playingListener);
  void refresh();
  return()=>{active=false;onLiveChange?.(false);controller.abort();window.clearTimeout(poll);window.clearTimeout(retry);window.clearInterval(watchdog);video?.removeEventListener('playing',playingListener);hls?.destroy();if(video){video.pause();video.removeAttribute('src');video.load();}};
 },[preview]);
 const failed=state.phase==='failed'||state.phase==='expired';
 const label=failed?'Prévia indisponível':playing?'Ao vivo':hasPlayed?'Reconectando':needsPlay?'Pronto para reproduzir':'Conectando';
 return <div className="camera-stage camera-stage-preview" role="region" aria-label={`Prévia de ${preview.name}`}>
  <video ref={ref} autoPlay muted playsInline controls aria-label={`Vídeo de ${preview.name}`} onPlaying={()=>{setPlaying(true);setHasPlayed(true);setNeedsPlay(false);onLiveChange?.(true);}} onWaiting={()=>{setPlaying(false);onLiveChange?.(false);}} onPause={()=>{setPlaying(false);onLiveChange?.(false);}}/>
  <span className={`camera-inline-status ${playing?'is-live':''}`} role="status" title={state.bitrate?`${state.bitrate} kb/s`:state.message}><i/>{label}</span>
  <button className="camera-inline-close" onClick={onClose} title="Fechar prévia" aria-label={`Fechar prévia de ${preview.name}`}><AppIcon name="close" size={16}/></button>
  {((!playing&&!hasPlayed)||failed)&&<div className="camera-inline-message">{needsPlay&&!failed?<button onClick={()=>void ref.current?.play().catch(()=>setNeedsPlay(true))}><AppIcon name="play" size={22}/><span>Reproduzir</span></button>:<><span aria-hidden="true">{failed?<AppIcon name="camera" size={24}/>:<span className="button-spinner"/>}</span><p>{failed?state.message:'Preparando a prévia…'}</p></>}</div>}
 </div>;
}
