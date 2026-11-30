import {useEffect, useRef, useState, type PointerEvent} from 'react';
import {InlineCameraPreview, type CameraPreview} from './InlineCameraPreview.js';

export type LprLinePoint = {x:number; y:number};
export type LprLine = [LprLinePoint, LprLinePoint];
export type LprLineDirection = 'both'|'a_to_b'|'b_to_a';

const DEFAULT_LINE: LprLine = [{x:20,y:50},{x:80,y:50}];
const ARROW_OFFSET = 26;
const ARROW_SHAPE = '0,-7 20,0 0,7';

export function LprLineEditor({preview, initial, initialDirection, saving, onSave, onClose}:{preview:CameraPreview; initial:LprLine|null; initialDirection?:LprLineDirection; saving:boolean; onSave:(line:LprLine,direction:LprLineDirection)=>void; onClose:()=>void}) {
 const container=useRef<HTMLDivElement>(null);
 const dragging=useRef<0|1|null>(null);
 const [bounds,setBounds]=useState({left:0,top:0,width:0,height:0});
 const [line,setLine]=useState<LprLine>(initial&&initial.length===2?initial:DEFAULT_LINE);
 const [direction,setDirection]=useState<LprLineDirection>(initialDirection||'both');
 const [message,setMessage]=useState('Aguarde a imagem para posicionar a linha.');
 useEffect(()=>{
  const root=container.current;if(!root)return;
  const update=()=>{const video=root.querySelector('video');if(!video||!video.videoWidth||!video.videoHeight)return;const outer=root.getBoundingClientRect(),rect=video.getBoundingClientRect();const scale=Math.min(rect.width/video.videoWidth,rect.height/video.videoHeight);const width=video.videoWidth*scale,height=video.videoHeight*scale;setBounds({left:rect.left-outer.left+(rect.width-width)/2,top:rect.top-outer.top+(rect.height-height)/2,width,height});setMessage('Arraste os dois pontos até a faixa onde o cruzamento deve ser contado, depois clique nas setas para escolher o sentido.');};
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
 const x1=px(line[0].x,'x'),y1=px(line[0].y,'y'),x2=px(line[1].x,'x'),y2=px(line[1].y,'y');
 const mx=(x1+x2)/2,my=(y1+y2)/2,length=Math.hypot(x2-x1,y2-y1)||1;
 // Right-of-A→B side (screen y-down) matches the backend's "a_to_b" (ends positive) crossing side.
 const nx=-(y2-y1)/length,ny=(x2-x1)/length;
 const forwardOn=direction==='both'||direction==='a_to_b', backwardOn=direction==='both'||direction==='b_to_a';
 const toggle=(side:'forward'|'backward')=>{
  setDirection(current=>{
   const fOn=current==='both'||current==='a_to_b', bOn=current==='both'||current==='b_to_a';
   if(side==='forward'){
    if(fOn) return bOn?'b_to_a':current; // turning forward off: keep backward if it was already on, else no-op
    return bOn?'both':'a_to_b';
   }
   if(bOn) return fOn?'a_to_b':current;
   return fOn?'both':'b_to_a';
  });
 };
 const arrowAngle=(ax:number,ay:number)=>Math.atan2(ay,ax)*180/Math.PI;
 return <div className="vi-region-editor vi-line-editor">
  <div className="vi-region-heading"><div><span>LINHA DE CRUZAMENTO</span><h3>Faixa de passagem · {preview.name}</h3></div></div>
  <p>{message}</p>
  <div className="vi-region-video" ref={container}>
   <InlineCameraPreview preview={preview} onClose={onClose}/>
   {bounds.width>0&&<svg className="vi-line-overlay" style={{position:'absolute',left:bounds.left,top:bounds.top}} width={bounds.width} height={bounds.height}>
    <line x1={x1} y1={y1} x2={x2} y2={y2}/>
    <g className={`vi-line-arrow${forwardOn?' active':''}`} transform={`translate(${mx+nx*ARROW_OFFSET},${my+ny*ARROW_OFFSET}) rotate(${arrowAngle(nx,ny)})`} onClick={()=>toggle('forward')} role="button" aria-pressed={forwardOn} aria-label={forwardOn?'Deixar de contar este sentido':'Contar cruzamentos neste sentido'}><polygon points={ARROW_SHAPE}/></g>
    <g className={`vi-line-arrow${backwardOn?' active':''}`} transform={`translate(${mx-nx*ARROW_OFFSET},${my-ny*ARROW_OFFSET}) rotate(${arrowAngle(-nx,-ny)})`} onClick={()=>toggle('backward')} role="button" aria-pressed={backwardOn} aria-label={backwardOn?'Deixar de contar este sentido':'Contar cruzamentos neste sentido'}><polygon points={ARROW_SHAPE}/></g>
    <circle cx={x1} cy={y1} r={9} className="vi-line-handle" onPointerDown={startDrag(0)} onPointerMove={moveDrag(0)} onPointerUp={stopDrag} onPointerCancel={stopDrag}/>
    <circle cx={x2} cy={y2} r={9} className="vi-line-handle" onPointerDown={startDrag(1)} onPointerMove={moveDrag(1)} onPointerUp={stopDrag} onPointerCancel={stopDrag}/>
   </svg>}
  </div>
  <div className="vi-region-summary"><span>Arraste os pontos para posicionar a linha. Clique numa seta para ativar ou desativar aquele sentido.</span><span>{direction==='both'?'Conta os dois sentidos':'Conta só um sentido'}</span></div>
  <div className="vi-region-actions"><button type="button" onClick={onClose}>Cancelar</button><button type="button" disabled={saving} onClick={()=>onSave(line,direction)}>Salvar linha</button></div>
 </div>;
}
