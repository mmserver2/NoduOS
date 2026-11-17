import {useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent} from 'react';
import {InlineCameraPreview, type CameraPreview} from './InlineCameraPreview.js';

export type LprRectangle = {x:number; y:number; width:number; height:number};
export type LprGrid = {type:'grid'; columns:number; rows:number; cells:number[]};
export type LprRegion = LprRectangle|LprGrid;
const COLUMNS=32, ROWS=18, TOTAL=COLUMNS*ROWS;

function isGrid(value:LprRegion|null):value is LprGrid { return !!value&&'type' in value&&value.type==='grid'; }
function fullCells(){return new Set(Array.from({length:TOTAL},(_,index)=>index));}
function selectedCells(value:LprRegion|null){
 if(value===null)return fullCells();
 if(isGrid(value)){
  const old=new Set(value.cells),output=new Set<number>();
  for(let row=0;row<ROWS;row++)for(let column=0;column<COLUMNS;column++){
   const oldColumn=Math.min(value.columns-1,Math.floor((column+.5)*value.columns/COLUMNS));
   const oldRow=Math.min(value.rows-1,Math.floor((row+.5)*value.rows/ROWS));
   if(old.has(oldRow*value.columns+oldColumn))output.add(row*COLUMNS+column);
  }
  return output;
 }
 const output=new Set<number>();
 for(let row=0;row<ROWS;row++)for(let column=0;column<COLUMNS;column++){
  const x=(column+.5)/COLUMNS,y=(row+.5)/ROWS;
  if(x>=value.x&&x<=value.x+value.width&&y>=value.y&&y<=value.y+value.height)output.add(row*COLUMNS+column);
 }
 return output;
}
function toRegion(cells:Set<number>):LprGrid|null{
 if(cells.size===TOTAL)return null;
 return {type:'grid',columns:COLUMNS,rows:ROWS,cells:[...cells].sort((a,b)=>a-b)};
}

export function LprRegionEditor({preview, initial, saving, onSave, onClose}:{preview:CameraPreview; initial:LprRegion|null; saving:boolean; onSave:(area:LprRegion|null)=>void; onClose:()=>void}) {
 const container=useRef<HTMLDivElement>(null),painting=useRef<boolean|null>(null);
 const [bounds,setBounds]=useState({left:0,top:0,width:0,height:0});
 const [cells,setCells]=useState<Set<number>>(()=>selectedCells(initial));
 const [message,setMessage]=useState('Aguarde a imagem para preparar a malha.');
 useEffect(()=>{
  const root=container.current;if(!root)return;
  const update=()=>{const video=root.querySelector('video');if(!video||!video.videoWidth||!video.videoHeight)return;const outer=root.getBoundingClientRect(),rect=video.getBoundingClientRect();const scale=Math.min(rect.width/video.videoWidth,rect.height/video.videoHeight);const width=video.videoWidth*scale,height=video.videoHeight*scale;setBounds({left:rect.left-outer.left+(rect.width-width)/2,top:rect.top-outer.top+(rect.height-height)/2,width,height});setMessage('Marque somente as células onde veículos podem passar. Arraste para desenhar cortes diagonais ou formatos livres.');};
  const observer=new ResizeObserver(update);observer.observe(root);const timer=window.setInterval(update,1000);update();return()=>{observer.disconnect();window.clearInterval(timer)};
 },[]);
 const region=useMemo(()=>toRegion(cells),[cells]);
 const paint=(index:number,state:boolean)=>setCells(old=>{if(old.has(index)===state)return old;const next=new Set(old);state?next.add(index):next.delete(index);return next;});
 const paintFromPoint=(event:PointerEvent<HTMLDivElement>)=>{const target=document.elementFromPoint(event.clientX,event.clientY) as HTMLElement|null;const raw=target?.closest<HTMLElement>('[data-lpr-cell]')?.dataset.lprCell;if(raw===undefined||painting.current===null)return;paint(Number(raw),painting.current);};
 const start=(event:PointerEvent<HTMLDivElement>)=>{const raw=(event.target as HTMLElement).closest<HTMLElement>('[data-lpr-cell]')?.dataset.lprCell;if(raw===undefined)return;const index=Number(raw),next=!cells.has(index);painting.current=next;paint(index,next);event.currentTarget.setPointerCapture(event.pointerId);};
 return <div className="vi-region-editor">
  <div className="vi-region-heading"><div><span>ÁREA DE LEITURA</span><h3>Malha de detecção · {preview.name}</h3></div><b>{cells.size} de {TOTAL} células</b></div>
  <p>{message}</p>
  <div className="vi-region-video" ref={container}>
   <InlineCameraPreview preview={preview} onClose={onClose}/>
   {bounds.width>0&&<div className="vi-region-grid" style={{...bounds,'--lpr-cols':COLUMNS,'--lpr-rows':ROWS} as CSSProperties} aria-label="Malha de seleção da área de leitura" onPointerDown={start} onPointerMove={paintFromPoint} onPointerUp={()=>{painting.current=null}} onPointerCancel={()=>{painting.current=null}}>
    {Array.from({length:TOTAL},(_,index)=><div key={index} data-lpr-cell={index} className={cells.has(index)?'is-selected':''} aria-hidden="true"/>)}
   </div>}
  </div>
  <div className="vi-region-summary"><span>{region?'A inteligência ignora as células escuras.':'A imagem inteira será analisada.'}</span><span>Toque ou arraste sobre os quadrados para incluir ou excluir áreas.</span></div>
  <div className="vi-region-actions"><button type="button" onClick={()=>setCells(fullCells())}>Imagem inteira</button><button type="button" onClick={()=>setCells(new Set())}>Limpar seleção</button><button type="button" onClick={onClose}>Cancelar</button><button type="button" disabled={cells.size===0||saving} onClick={()=>onSave(region)}>Salvar área</button></div>
 </div>;
}
