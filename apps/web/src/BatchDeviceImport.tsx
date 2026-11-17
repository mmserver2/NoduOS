import {useRef,useState,type FormEvent} from 'react';
import type {DiscoveryCandidate} from './DiscoveryResults.js';

type Profile={id:string;manufacturer:string;model:string;kind:string;protocol:string;status:'ready'|'catalog'};
type Result={ip:string;ok:boolean;message:string};
export function BatchDeviceImport({items,profiles,condominiumId,token,onIntegrated,onClear,onRunningChange}:{items:DiscoveryCandidate[];profiles:Profile[];condominiumId:string;token:string;onIntegrated:(ip:string)=>void;onClear:()=>void;onRunningChange:(running:boolean)=>void}){
 const [profileId,setProfileId]=useState(''),[username,setUsername]=useState(''),[password,setPassword]=useState(''),[running,setRunning]=useState(false),[results,setResults]=useState<Result[]>([]),[progress,setProgress]=useState(0),[total,setTotal]=useState(0);
 const keys=useRef(new Map<string,string>());
 const profile=profiles.find(item=>item.id===profileId);
 async function submit(event:FormEvent){
  event.preventDefault();if(running||!profile||profile.status!=='ready'||!items.length)return;
  if(['camera','nvr'].includes(profile.kind)&&(!username||!password)){setResults([{ip:'Lote',ok:false,message:'Informe usuário e senha para as câmeras.'}]);return;}
  const batch=[...items];setRunning(true);onRunningChange(true);setProgress(0);setTotal(batch.length);setResults([]);
  const next:Result[]=[];
  for(const [index,item] of batch.entries()){
   const key=keys.current.get(item.ipAddress)||`device-batch-${crypto.randomUUID()}`;keys.current.set(item.ipAddress,key);
   try{
    const response=await fetch(`/api/v1/condominiums/${condominiumId}/devices`,{method:'POST',credentials:'include',headers:{authorization:`Bearer ${token}`,'content-type':'application/json','idempotency-key':key},body:JSON.stringify({ipAddress:item.ipAddress,name:`${profile.model} ${item.ipAddress}`,profileId:profile.id,username,password,startPreview:false})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(data.error?.message||`Falha HTTP ${response.status}`);
    next.push({ip:item.ipAddress,ok:true,message:'Integrado'});onIntegrated(item.ipAddress);
   }catch(reason){next.push({ip:item.ipAddress,ok:false,message:reason instanceof Error?reason.message:'Falha ao integrar'});}
   setProgress(index+1);setResults([...next]);
  }
  if(next.every(result=>result.ok)){setUsername('');setPassword('');keys.current.clear();}
  setRunning(false);onRunningChange(false);
 }
 return <section className="panel device-import" aria-label="Adicionar equipamentos em lote"><p className="eyebrow">Integração em lote</p><h2>{items.length} equipamento(s) selecionado(s)</h2><p className="help-text">Escolha um perfil homologado para equipamentos iguais. Cada IP será cadastrado individualmente; falhas não desfazem os demais cadastros. Confirme modelo e credenciais antes de começar.</p><form onSubmit={event=>void submit(event)}><div className="form-grid"><label>Perfil / modelo<select required value={profileId} disabled={running} onChange={event=>{keys.current.clear();setProfileId(event.target.value);}}><option value="">Selecione o perfil</option>{profiles.filter(item=>item.status==='ready').map(item=><option key={item.id} value={item.id}>{item.manufacturer} · {item.model} · {item.kind}</option>)}</select></label><label>Usuário comum<input required={Boolean(profile&&['camera','nvr'].includes(profile.kind))} autoComplete="off" value={username} disabled={running} onChange={event=>{keys.current.clear();setUsername(event.target.value);}}/></label><label>Senha comum<input required={Boolean(profile&&['camera','nvr'].includes(profile.kind))} type="password" autoComplete="new-password" value={password} disabled={running} onChange={event=>{keys.current.clear();setPassword(event.target.value);}}/></label></div><p className="help-text">As credenciais são cifradas separadamente no cofre para cada equipamento. A prévia de vídeo não será iniciada durante o lote.</p><div className="action-row"><button className="primary" disabled={running||!profile||!items.length}>{running?`Integrando ${progress} de ${total}…`:'Adicionar selecionados'}</button><button className="secondary" type="button" disabled={running} onClick={onClear}>Limpar seleção</button></div></form>{results.length>0&&<div className="batch-results" role="status"><strong>Resultado por equipamento</strong>{results.map(result=><p key={result.ip} className={result.ok?'success':'error'}>{result.ip}: {result.message}</p>)}</div>}</section>;
}
