import {useState} from 'react';
import {Dialog} from './UI.js';
type Capability={id:string;label:string;implementation:string;requirement:string};
const featureLabels:Record<string,string>={'live-stream':'vídeo ao vivo','camera-inspection':'consulta da câmera','onvif-profile-s':'ONVIF','device-info':'informações do equipamento','people':'cadastro de pessoas','access-events':'eventos de acesso','door-control':'abertura de porta'};
export const describeProfileFeatures=(features:string[])=>features.map(id=>featureLabels[id]||id).join(', ');
export function ProfileCapabilities({profile}:{profile:{capabilities?:Capability[];compatibilityNote?:string}}){
 if(!profile.capabilities?.length)return null;
 const implemented=profile.capabilities.filter(c=>c.implementation==='implemented'),documented=profile.capabilities.filter(c=>c.implementation!=='implemented');
 return <details className="help-text"><summary>Funções e compatibilidade do modelo</summary>{implemented.length>0&&<><h3>Disponível no NodeOS</h3><ul>{implemented.map(c=><li key={c.id}>{c.label}</li>)}</ul></>}<h3>Documentado, aguardando integração e validação</h3><ul>{documented.map(c=><li key={c.id}>{c.label}<small> — {c.requirement}</small></li>)}</ul><p>{profile.compatibilityNote}</p></details>;
}
type Result={items:{id:string;state:string;value?:string}[];configurationChanged:boolean};
const labels:Record<string,string>={model:'Modelo informado',firmware:'Firmware',apiVersion:'Versão da API HTTP',deviceClass:'Classe do equipamento',onvifVersion:'Versão ONVIF',extraStreams:'Streams secundários'};
export function IntelbrasInspection({name,inspect}:{name:string;inspect:()=>Promise<Result>}){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[result,setResult]=useState<Result|null>(null),[error,setError]=useState('');
 async function run(){setOpen(true);setBusy(true);setResult(null);setError('');try{setResult(await inspect());}catch(e){setError(e instanceof Error?e.message:'Não foi possível consultar a câmera.');}finally{setBusy(false);}}
 return <><button type="button" className="text-button" disabled={busy} onClick={()=>void run()}>{busy?'Consultando…':'Consultar API'}</button>{open&&<Dialog title={'API · '+name} description="Consulta de modelo e versões. As configurações da câmera são preservadas." onClose={()=>setOpen(false)}>{busy&&<p role="status">Consultando a câmera pelo túnel…</p>}{error&&<p role="alert" className="error">{error}</p>}{result&&<><dl>{result.items.map(item=><div key={item.id}><dt>{labels[item.id]||item.id}</dt><dd>{item.state==='available'?item.value:item.state==='unsupported'?'Não informado por este firmware':'Sem resposta'}</dd></div>)}</dl><p className="help-text">A presença da API não confirma recursos de IA, áudio ou PTZ. Cada função depende do equipamento e precisa de validação.</p></>}</Dialog>}</>;
}
