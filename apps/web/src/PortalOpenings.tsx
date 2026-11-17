import {useCallback,useEffect,useRef,useState} from 'react';
import {AppIcon} from './AppIcon.js';
import {InlineCameraPreview,type CameraPreview} from './InlineCameraPreview.js';

type Point={id:string;name:string;cameraName:string};
type Preview=CameraPreview&{previewId:string};
type Result='accepted'|'rejected'|'unknown'|'pending';

async function request<T>(token:string,path:string,body?:unknown,key?:string):Promise<T>{
 const response=await fetch(`/api${path}`,{method:body===undefined?'GET':'POST',credentials:'include',headers:{authorization:`Bearer ${token}`,...(body===undefined?{}:{'content-type':'application/json','x-noduos-csrf':'1'}),...(key?{'idempotency-key':key}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error?.message||'Não foi possível concluir a operação.');
 return data as T;
}

export function PortalOpenings({token}:{token:string}){
 const [points,setPoints]=useState<Point[]>([]),[selected,setSelected]=useState<Point|null>(null);
 const [preview,setPreview]=useState<Preview|null>(null),[live,setLive]=useState(false),[seenVideo,setSeenVideo]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<Result|null>(null);
 const requestKey=useRef<string|null>(null);
 const resultRef=useRef<Result|null>(null);resultRef.current=result;
 const autoPreviewStarted=useRef(false);
 const reconnectTimer=useRef<number|undefined>(undefined),reconnectTimes=useRef<number[]>([]);
 const refresh=useCallback(async()=>{
  try{const data=await request<{items:Point[]}>(token,'/v1/portal/openings');setPoints(data.items);setError('');}
  catch(reason){setError(reason instanceof Error?reason.message:'Acessos indisponíveis.');}
 },[token]);
 useEffect(()=>{void refresh();return()=>{window.clearTimeout(reconnectTimer.current);setLive(false);};},[refresh]);
 async function watch(point:Point){
  if(busy)return;
  window.clearTimeout(reconnectTimer.current);
  setBusy(true);setError('');setResult(null);setLive(false);setSeenVideo(false);setPreview(null);setSelected(point);requestKey.current=null;
  try{const data=await request<Preview>(token,`/v1/portal/openings/${point.id}/preview`,{});setPreview({...data,name:point.cameraName});}
  catch(reason){setError(reason instanceof Error?reason.message:'Câmera indisponível.');}
  finally{setBusy(false);}
 }
 function reconnect(point:Point){
  window.clearTimeout(reconnectTimer.current);
  const now=Date.now();reconnectTimes.current=reconnectTimes.current.filter(time=>now-time<60000);
  const delay=reconnectTimes.current.length>=3?Math.max(5000,61000-(now-reconnectTimes.current[0]!)):5000;
  reconnectTimer.current=window.setTimeout(()=>{if(resultRef.current)return;reconnectTimes.current.push(Date.now());void watch(point);},delay);
 }
 useEffect(()=>{
  if(points.length===1&&!autoPreviewStarted.current){
   autoPreviewStarted.current=true;
   void watch(points[0]!);
  }
 },[points]);
 async function open(){
  if(busy||!seenVideo||!selected||!preview||result)return;
  const key=requestKey.current||`portal-opening-${crypto.randomUUID()}`;requestKey.current=key;
  setBusy(true);setError('');
  try{const data=await request<{state:Result}>(token,`/v1/portal/openings/${selected.id}/activate`,{previewId:preview.previewId},key);setResult(data.state);}
  catch(reason){setResult('unknown');setError(`${reason instanceof Error?reason.message:'Não foi possível confirmar a abertura.'} Verifique a porta antes de tentar novamente.`);}
  finally{setBusy(false);}
 }
 const message=result==='accepted'?'Comando aceito pela controladora. Confira visualmente se a porta abriu.':result==='rejected'?'A controladora recusou o comando. A porta pode continuar fechada.':result==='unknown'?'Não foi possível confirmar o resultado. Confira a porta antes de solicitar outra abertura.':result==='pending'?'Comando em andamento. Não envie novamente.':'';
 return <section className="resident-openings" aria-label="Abertura de acessos">
  <div className="resident-section-heading"><div><p className="section-overline">ACESSO ACOMPANHADO</p><h2>Abrir com câmera</h2></div><button className="secondary" onClick={()=>void refresh()} disabled={busy} aria-label="Atualizar acessos"><AppIcon name="refresh" size={16}/></button></div>
  <p className="resident-openings-intro">Veja a entrada ao vivo antes de acionar um acesso autorizado. A câmera não grava pelo portal.</p>
  {error&&<p className="error" role="alert">{error}</p>}
  {!points.length&&!error?<div className="resident-card"><p>Nenhuma abertura remota liberada para seu cadastro.</p><small>O gestor precisa associar câmera, controladora e permissão ao ponto de acesso.</small></div>:<div className="resident-opening-points">{points.map(point=><button key={point.id} className={selected?.id===point.id?'is-selected':''} onClick={()=>void watch(point)} disabled={busy}><span className="resident-action-icon"><AppIcon name="access" size={19}/></span><span><strong>{point.name}</strong><small>Câmera: {point.cameraName}</small></span><AppIcon name="arrow" size={15}/></button>)}</div>}
  {selected&&<div className={`resident-opening-stage${busy?' is-sending':''}${result?` has-result state-${result}`:''}`}><div className="resident-opening-title"><div><span className="resident-opening-overline">CÂMERA DO ACESSO</span><h3>{selected.name}</h3></div><span className={live?'is-live':''}>{live?'● Ao vivo':seenVideo?'Imagem vista':'Conectando'}</span></div>{preview?<InlineCameraPreview preview={preview} onFailure={()=>reconnect(selected)} onClose={()=>{window.clearTimeout(reconnectTimer.current);setPreview(null);setLive(false);setSeenVideo(false);setResult(null);requestKey.current=null;}} onLiveChange={value=>{setLive(value);if(value)setSeenVideo(true);}}/>:<div className="resident-opening-placeholder" role="status"><AppIcon name="camera" size={28}/>{busy?'Preparando a câmera…':'Prévia indisponível. Selecione o acesso novamente.'}</div>}<div className="resident-opening-control"><div className="resident-opening-control-copy"><span className="resident-opening-control-icon"><AppIcon name="access" size={19}/></span><div><strong>Comando de abertura</strong><small>{live?'Confira a passagem pela câmera antes de tocar.':seenVideo?'Vídeo interrompido; você ainda pode abrir após conferir a passagem.':'Disponível após a primeira imagem da câmera.'}</small></div></div><button className="resident-opening-button" onClick={()=>void open()} disabled={!preview||!seenVideo||busy||Boolean(result)} aria-busy={busy}><span className="resident-opening-button-icon"><AppIcon name={result==='accepted'?'check':'access'} size={22}/></span><span className="resident-opening-button-text"><strong>{busy?'Enviando comando…':result==='accepted'?'Comando aceito':result?'Resultado registrado':'Abrir acesso'}</strong><small>{busy?'Aguarde a resposta da controladora':result?'Consulte o estado abaixo':'Toque para acionar a porta'}</small></span><AppIcon name="arrow" size={19}/></button><div className="resident-opening-device-state" aria-live="polite"><span className={`resident-opening-state-dot${result==='accepted'?' is-confirmed':result==='unknown'||result==='rejected'?' is-warning':''}`}/><span>{result==='accepted'?'Controladora confirmou o comando':result==='rejected'?'Controladora recusou o comando':result==='unknown'?'Confirmação indisponível':busy?'Aguardando a controladora':'Posição física da porta não monitorada'}</span></div>{message&&<p className={`resident-opening-result state-${result}`} role="status">{message}</p>}</div></div>}
 </section>;
}
