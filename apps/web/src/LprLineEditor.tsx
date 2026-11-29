import {useEffect, useRef, useState, type PointerEvent} from 'react';
import {InlineCameraPreview, type CameraPreview} from './InlineCameraPreview.js';

export type LprLinePoint = {x:number; y:number};
export type LprLine = [LprLinePoint, LprLinePoint];

const DEFAULT_LINE: LprLine = [{x:20,y:50},{x:80,y:50}];

export function LprLineEditor({preview, initial, saving, onSave, onClose}:{preview:CameraPreview; initial:LprLine|null; saving:boolean; onSave:(line:LprLine)=>void; onClose:()=>void}) {
 const container=useRef<HTMLDivElement>(null);
 const dragging=useRef<0|1|null>(null);
 const [bounds,setBounds]=useState({left:0,top:0,width:0,height:0});
 const [line,setLine]=useState<LprLine>(initial&&initial.length===2?initial:DEFAULT_LINE);
 const [message,setMessage]=useState('Aguarde a imagem para posicionar a linha.');
 useEffect(()=>{
  const root=container.current;if(!root)return;
  const update=()=>{const video=root.querySelector('video');if(!video||!video.videoWidth||!video.videoHeight)return;const outer=root.getBoundingClientRect(),rect=video.getBoundingClientRect();const scale=Math.min(rect.width/video.videoWidth,rect.height/video.videoHeight);const width=video.videoWidth*scale,height=video.videoHeight*scale;setBounds({left:rect.left-outer.left+(rect.width-width)/2,top:rect.top-outer.top+(rect.height-height)/2,width,height});setMessage('Arraste os dois pontos até a faixa onde o cruzamento deve ser contado.');};
  const observer=new ResizeObserver(update);observer.observe(root);const timer=window.setInterval(update,1000);update();return()=>{observer.disconnect();window.clearInterval(timer)};
 },[]);
 const pointFromEvent=(event:PointerEvent)=>{
  const rect=container.current!.getBoundingClientRect();
  const x=Math.min(100,Math.max(0,((event.clientX-rect.left-bounds.left)/bounds.width)*100));
  const y=Math.min(100,Math.max(0,((event.clientY-rect.top-bounds.top)/bounds.height)*100));
  return {x,y};
 };
 const startDrag=(index:0|1)=>(event:PointerEvent<SVGCircleElement>)=>{dragging.current=index;event.currentTarget.setPointerCapture(event.pointerId);};
 const moveDrag=(index:0|1)=>(event:PointerEvent<SVGCircleElement>)=>{if(dragging.current!==index||!bounds.width)return;const point=pointFromEvent(event);setLine(old=>{const next=[old[0],old[1]] as LprLine;next[index]=point;return next;});};
 const stopDrag=()=>{dragging.current=null;};
 const px=(percent:number,axis:'x'|'y')=>percent/100*(axis==='x'?bounds.width:bounds.height);
 return <div className="vi-region-editor vi-line-editor">
  <div className="vi-region-heading"><div><span>LINHA DE CRUZAMENTO</span><h3>Faixa de passagem · {preview.name}</h3></div></div>
  <p>{message}</p>
  <div className="vi-region-video" ref={container}>
   <InlineCameraPreview preview={preview} onClose={onClose}/>
   {bounds.width>0&&<svg className="vi-line-overlay" style={{position:'absolute',left:bounds.left,top:bounds.top}} width={bounds.width} height={bounds.height}>
    <line x1={px(line[0].x,'x')} y1={px(line[0].y,'y')} x2={px(line[1].x,'x')} y2={px(line[1].y,'y')}/>
    <circle cx={px(line[0].x,'x')} cy={px(line[0].y,'y')} r={9} className="vi-line-handle" onPointerDown={startDrag(0)} onPointerMove={moveDrag(0)} onPointerUp={stopDrag} onPointerCancel={stopDrag}/>
    <circle cx={px(line[1].x,'x')} cy={px(line[1].y,'y')} r={9} className="vi-line-handle" onPointerDown={startDrag(1)} onPointerMove={moveDrag(1)} onPointerUp={stopDrag} onPointerCancel={stopDrag}/>
   </svg>}
  </div>
  <div className="vi-region-summary"><span>Arraste os dois pontos até a faixa onde o cruzamento deve ser contado.</span><span>A direção é ajustada em “Ajustar”.</span></div>
  <div className="vi-region-actions"><button type="button" onClick={onClose}>Cancelar</button><button type="button" disabled={saving} onClick={()=>onSave(line)}>Salvar linha</button></div>
 </div>;
}
