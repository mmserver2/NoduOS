import {useState} from 'react';
import {AppIcon} from './AppIcon.js';
import {EmptyState,SearchField} from './UI.js';

export interface DiscoveryCandidate {
 ipAddress:string;openPorts:number[];vendor:string;discoveryKind:string;
 recommendedName:string;recommendedDeviceType:string;recommendedIntegrationProtocol?:string;
 recommendedApiScheme?:string;recommendedApiPort?:number;confidence:string;
 macAddress?:string|null;manufacturer?:string|null;model?:string|null;hostname?:string|null;
}
const brands:Record<string,string>={intelbras:'Intelbras',hikvision:'Hikvision',dahua:'Dahua',mikrotik:'MikroTik',ubiquiti:'Ubiquiti'};
export function discoveryIdentity(item:DiscoveryCandidate){
 const protocol=(item.recommendedIntegrationProtocol||item.discoveryKind||'').toLowerCase();
 const vendor=(item.manufacturer||item.vendor||'').trim();
 const manufacturer=['unknown','onvif','rtsp','network_candidate',''].includes(vendor.toLowerCase())?null:brands[vendor.toLowerCase()]||vendor;
 const kind=item.recommendedDeviceType;
 const video=['camera','nvr'].includes(kind)||/onvif|rtsp/.test(protocol);
 const category=video?'video':['facial','access-control'].includes(kind)?'access':kind==='alarm'?'alarm':'network';
 const type=category==='video'?(kind==='nvr'?'Gravador de vídeo':'Vídeo IP'):category==='access'?'Controle de acesso':category==='alarm'?'Alarme':'Dispositivo de rede';
 const icon=category==='video'?'camera':category==='access'?'access':category==='alarm'?'alarm':'devices';
 const protocolName=/onvif/.test(protocol)?'ONVIF':/rtsp/.test(protocol)?'RTSP':/isapi/.test(protocol)?'ISAPI':/http/.test(protocol)?'HTTP':null;
 const suppliedMac=item.macAddress?.trim()||'';
 const rawMac=/^(?:[a-f0-9]{2}[:-]){5}[a-f0-9]{2}$|^[a-f0-9]{12}$/i.test(suppliedMac)?suppliedMac.replace(/[:-]/g,'').toUpperCase():'';
 const mac=rawMac.length===12&&/^[A-F0-9]{12}$/.test(rawMac)?rawMac.match(/../g)!.join(':'):null;
 const locallyAssigned=mac?Boolean(parseInt(rawMac.slice(0,2),16)&2):false;
 return {manufacturer,category,type,icon,protocolName,mac,locallyAssigned};
}
export function DiscoveryResults({items,selected,onSelect,busy,scanned,onScan,batchSelected=[],onToggleBatch,locked=false}:{items:DiscoveryCandidate[];selected:string|null;onSelect:(item:DiscoveryCandidate)=>void;busy:boolean;scanned:boolean;onScan:()=>void;batchSelected?:string[];onToggleBatch?:(item:DiscoveryCandidate)=>void;locked?:boolean}){
 const [query,setQuery]=useState(''),[filter,setFilter]=useState('all');
 const classifications=items.map(item=>({item,identity:discoveryIdentity(item)}));
 const counts={video:classifications.filter(x=>x.identity.category==='video').length,access:classifications.filter(x=>x.identity.category==='access').length,network:classifications.filter(x=>x.identity.category==='network').length};
 const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const visible=classifications.filter(({item,identity})=>(filter==='all'||identity.category===filter)&&normalize([item.ipAddress,identity.mac,identity.manufacturer,identity.type,item.model,item.hostname].join(' ')).includes(normalize(query)));
 return <section className="discovery-results records-surface" aria-labelledby="discovery-heading">
  <div className="records-heading"><div><span className="section-overline">Da rede para o seu espaço</span><h2 id="discovery-heading">Equipamentos encontrados <span className="count-badge">{items.length}</span></h2></div><button className="secondary" disabled={busy||locked} onClick={onScan}><AppIcon name="refresh" size={15}/>{busy?'Buscando…':'Nova varredura'}</button></div>
  <div className="discovery-category-tabs" aria-label="Filtrar tipo de equipamento">{([{id:'all',label:'Todos',icon:'grid',count:items.length},{id:'video',label:'Vídeo',icon:'camera',count:counts.video},{id:'access',label:'Acesso',icon:'access',count:counts.access},{id:'network',label:'Rede e outros',icon:'devices',count:counts.network},{id:'alarm',label:'Alarmes',icon:'alarm',count:classifications.filter(x=>x.identity.category==='alarm').length}]).filter(tab=>tab.id==='all'||tab.count>0).map(tab=><button key={tab.id} aria-pressed={filter===tab.id} onClick={()=>setFilter(tab.id)}><AppIcon name={tab.icon} size={15}/>{tab.label}<span>{tab.count}</span></button>)}</div>
  <div className="equipment-search-row"><SearchField value={query} onChange={setQuery} placeholder="Buscar IP, fabricante, modelo ou MAC" label="Buscar equipamentos encontrados"/><span className="discovery-result-count">{visible.length} de {items.length} equipamentos</span></div>
  {busy?<div className="discovery-scanning" role="status"><span className="discovery-scan-art"><AppIcon name="search" size={26}/><i/></span><h3>Conhecendo sua rede</h3><p>Verificando os equipamentos da rede cadastrada.<br/>Aguarde a conclusão da varredura.</p></div>:visible.length?<div className="discovery-results-grid">{visible.map(({item,identity})=><div key={item.ipAddress} className="discovery-result-wrap">{onToggleBatch&&<label className="discovery-batch-check"><input type="checkbox" disabled={locked} aria-label={`Selecionar ${item.ipAddress} para lote`} checked={batchSelected.includes(item.ipAddress)} onChange={()=>onToggleBatch(item)}/> Adicionar em lote</label>}<button type="button" disabled={locked} aria-pressed={selected===item.ipAddress} className={`discovery-result-card ${selected===item.ipAddress?'selected':''}`} onClick={()=>onSelect(item)}>
   <div className="discovery-result-top"><span className={`discovery-device-icon device-${identity.category}`}><AppIcon name={identity.icon} size={23}/></span><span className="discovery-evidence-label">{identity.protocolName||'Serviço de rede'}</span>{selected===item.ipAddress&&<span className="discovery-selected-check" aria-label="Selecionado"><AppIcon name="check" size={13}/></span>}</div>
   <span className="discovery-device-type">{identity.type}<small>Tipo sugerido</small></span>
   <strong className="discovery-ip">{item.ipAddress}</strong>
   <span className="discovery-manufacturer">{identity.manufacturer||'Fabricante não identificado'}</span>
   {item.model&&<span className="discovery-model">{item.model}</span>}
   <div className="discovery-metadata"><span>MAC</span><span title={identity.locallyAssigned?'Endereço local/privado: o prefixo não comprova o fabricante.':identity.mac?'Endereço informado pela descoberta.':'O endereço MAC não é coletado pela varredura atual através do túnel.'}>{identity.mac||'Não disponível'}{identity.locallyAssigned?' · privado':''}</span></div>
   <div className="discovery-port-row"><span>Portas</span><span>{item.openPorts.slice(0,5).map(port=><i key={port}>{port}</i>)}{item.openPorts.length>5&&<i>+{item.openPorts.length-5}</i>}</span></div>
   <span className="discovery-card-action">Configurar integração<AppIcon name="arrow" size={15}/></span>
  </button></div>)}</div>:<EmptyState icon="devices" title={!scanned?'Descubra o que conecta seu espaço':items.length?'Nenhum resultado neste filtro':'Nenhum equipamento novo encontrado'} detail={!scanned?'Inicie uma varredura para encontrar e organizar os equipamentos disponíveis.':items.length?'Ajuste a busca ou o tipo de equipamento.':'Os equipamentos já integrados ficam nos módulos correspondentes.'} action={!scanned?<button className="primary" onClick={onScan}><AppIcon name="search" size={15}/>Iniciar descoberta</button>:undefined}/>}
  <footer className="discovery-identification-note"><AppIcon name="eye" size={16}/><div><strong>Identificação assistida</strong><p>O tipo é uma sugestão baseada nos serviços detectados. Confirme o modelo ao integrar. O MAC pode ajudar a identificar o fabricante, mas não determina o tipo do equipamento.</p></div></footer>
 </section>;
}
