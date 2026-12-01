import {useEffect, useRef, useState, type PointerEvent} from 'react';
import {InlineCameraPreview, type CameraPreview} from './InlineCameraPreview.js';

export type LprLinePoint = {x:number; y:number};
export type LprLine = [LprLinePoint, LprLinePoint];
export type LprLineDirection = 'both'|'a_to_b'|'b_to_a';
export type LprLineEntry = {line:LprLine; direction:LprLineDirection};

const DEFAULT_LINE: LprLine = [{x:20,y:50},{x:80,y:50}];
const ARROW_OFFSET = 26;
const ARROW_SHAPE = '0,-7 20,0 0,7';
const LINE_COLORS = ['#d4e600','#4f8fe0','#ef8a4a','#a78bfa','#34d399','#f472b6','#f59e0b','#38bdf8'];
const MAX_LINES = 8;

export function LprLineEditor({preview, initial, saving, onSave, onClose}:{preview:CameraPreview; initial:LprLineEntry[]|null; saving:boolean; onSave:(lines:LprLineEntry[])=>void; onClose:()=>void}) {
 const container=useRef<HTMLDivElement>(null);
 const dragging=useRef<{line:number;point:0|1}|null>(null);
 const [bounds,setBounds]=useState({left:0,top:0,width:0,height:0});
 const [lines,setLines]=useState<LprLineEntry[]>(initial&&initial.length?initial:[{line:DEFAULT_LINE,direction:'both'}]);
 const [message,setMessage]=useState('Aguarde a imagem para posicionar a linha.');
 useEffect(()=>{
  const root=container.current;if(!root)return;
  const update=()=>{const video=root.querySelector('video');if(!video||!video.videoWidth||!video.videoHeight)return;const outer=root.getBoundingClientRect(),rect=video.getBoundingClientRect();const scale=Math.min(rect.width/video.videoWidth,rect.height/video.videoHeight);const width=video.videoWidth*scale,height=video.videoHeight*scale;setBounds({left:rect.left-outer.left+(rect.width-width)/2,top:rect.top-outer.top+(rect.height-height)/2,width,height});setMessage('Arraste os pontos até a faixa onde o cruzamento deve ser contado, depois clique nas setas para escolher o sentido.');};
  const observer=new ResizeObserver(update);observer.observe(root);const timer=window.setInterval(update,1000);update();return()=>{observer.disconnect();window.clearInterval(timer)};
 },[]);
 const pointFromEvent=(event:PointerEvent)=>{
  const rect=container.current!.getBoundingClientRect();
  const x=Math.min(100,Math.max(0,((event.clientX-rect.left-bounds.left)/bounds.width)*100));
  const y=Math.min(100,Math.max(0,((event.clientY-rect.top-bounds.top)/bounds.height)*100));
  return {x,y};
 };
 const startDrag=(lineIndex:number,pointIndex:0|1)=>(event:PointerEvent<SVGCircleElement>)=>{dragging.current={line:lineIndex,point:pointIndex};event.currentTarget.setPointerCapture(event.pointerId);};
 const moveDrag=(lineIndex:number,pointIndex:0|1)=>(event:PointerEvent<SVGCircleElement>)=>{if(!dragging.current||dragging.current.line!==lineIndex||dragging.current.point!==pointIndex||!bounds.width)return;const point=pointFromEvent(event);setLines(old=>old.map((entry,i)=>{if(i!==lineIndex)return entry;const next=[entry.line[0],entry.line[1]] as LprLine;next[pointIndex]=point;return {...entry,line:next};}));};
 const stopDrag=()=>{dragging.current=null;};
 const px=(percent:number,axis:'x'|'y')=>percent/100*(axis==='x'?bounds.width:bounds.height);
 const addLine=()=>setLines(old=>{if(old.length>=MAX_LINES)return old;const y=Math.min(85,15+old.length*12);return [...old,{line:[{x:20,y},{x:80,y}],direction:'both'}];});
 const removeLine=(index:number)=>setLines(old=>old.length>1?old.filter((_,i)=>i!==index):old);
 const toggleDirection=(lineIndex:number,side:'forward'|'backward')=>setLines(old=>old.map((entry,i)=>{
  if(i!==lineIndex)return entry;
  const fOn=entry.direction==='both'||entry.direction==='a_to_b', bOn=entry.direction==='both'||entry.direction==='b_to_a';
  let direction:LprLineDirection=entry.direction;
  if(side==='forward')direction=fOn?(bOn?'b_to_a':entry.direction):(bOn?'both':'a_to_b');
  else direction=bOn?(fOn?'a_to_b':entry.direction):(fOn?'both':'b_to_a');
  return {...entry,direction};
 }));
 const arrowAngle=(ax:number,ay:number)=>Math.atan2(ay,ax)*180/Math.PI;
 return <div className="vi-region-editor vi-line-editor">
  <div className="vi-region-heading"><div><span>LINHA DE CRUZAMENTO</span><h3>Faixa de passagem · {preview.name}</h3></div></div>
  <p>{message}</p>
  <div className="vi-region-video" ref={container}>
   <InlineCameraPreview preview={preview} onClose={onClose}/>
   {bounds.width>0&&<svg className="vi-line-overlay" style={{position:'absolute',left:bounds.left,top:bounds.top}} width={bounds.width} height={bounds.height}>
    {lines.map((entry,lineIndex)=>{
     const color=LINE_COLORS[lineIndex%LINE_COLORS.length];
     const x1=px(entry.line[0].x,'x'),y1=px(entry.line[0].y,'y'),x2=px(entry.line[1].x,'x'),y2=px(entry.line[1].y,'y');
     const mx=(x1+x2)/2,my=(y1+y2)/2,length=Math.hypot(x2-x1,y2-y1)||1;
     const nx=-(y2-y1)/length,ny=(x2-x1)/length;
     const forwardOn=entry.direction==='both'||entry.direction==='a_to_b', backwardOn=entry.direction==='both'||entry.direction==='b_to_a';
     return <g key={lineIndex}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} style={{stroke:color}}/>
      <g className="vi-line-arrow" transform={`translate(${mx+nx*ARROW_OFFSET},${my+ny*ARROW_OFFSET}) rotate(${arrowAngle(nx,ny)})`} onClick={()=>toggleDirection(lineIndex,'forward')} role="button" aria-pressed={forwardOn} aria-label={forwardOn?'Deixar de contar este sentido':'Contar cruzamentos neste sentido'}><polygon points={ARROW_SHAPE} style={forwardOn?{fill:color,stroke:color}:undefined}/></g>
      <g className="vi-line-arrow" transform={`translate(${mx-nx*ARROW_OFFSET},${my-ny*ARROW_OFFSET}) rotate(${arrowAngle(-nx,-ny)})`} onClick={()=>toggleDirection(lineIndex,'backward')} role="button" aria-pressed={backwardOn} aria-label={backwardOn?'Deixar de contar este sentido':'Contar cruzamentos neste sentido'}><polygon points={ARROW_SHAPE} style={backwardOn?{fill:color,stroke:color}:undefined}/></g>
      <circle cx={x1} cy={y1} r={9} className="vi-line-handle" style={{fill:color}} onPointerDown={startDrag(lineIndex,0)} onPointerMove={moveDrag(lineIndex,0)} onPointerUp={stopDrag} onPointerCancel={stopDrag}/>
      <circle cx={x2} cy={y2} r={9} className="vi-line-handle" style={{fill:color}} onPointerDown={startDrag(lineIndex,1)} onPointerMove={moveDrag(lineIndex,1)} onPointerUp={stopDrag} onPointerCancel={stopDrag}/>
     </g>;
    })}
   </svg>}
  </div>
  <div className="vi-line-list">{lines.map((entry,index)=><div className="vi-line-chip" key={index}><span className="vi-line-swatch" style={{background:LINE_COLORS[index%LINE_COLORS.length]}}/><span>Linha {index+1} · {entry.direction==='both'?'os dois sentidos':'um sentido'}</span>{lines.length>1&&<button type="button" onClick={()=>removeLine(index)}>Remover</button>}</div>)}<button type="button" className="vi-line-add" onClick={addLine} disabled={lines.length>=MAX_LINES}>+ Nova linha</button></div>
  <div className="vi-region-summary"><span>Arraste os pontos para posicionar cada linha. Clique numa seta para ativar ou desativar aquele sentido.</span></div>
  <div className="vi-region-actions"><button type="button" onClick={onClose}>Cancelar</button><button type="button" disabled={saving} onClick={()=>onSave(lines)}>Salvar linhas</button></div>
 </div>;
}
