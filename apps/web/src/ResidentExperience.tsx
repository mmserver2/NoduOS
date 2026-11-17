import {useEffect,useState} from 'react';
import {AppIcon} from './AppIcon.js';
import {ContextSwitcher} from './Hierarchy.js';
import {MyAccount} from './MyAccount.js';
import {PortalOpenings} from './PortalOpenings.js';
import {ResidentHome} from './ResidentHome.js';
import {NodeVoiceCall} from './NodeVoiceCall.js';
import {CommunityPortal} from './CommunityPortal.js';
import {useBrand} from './Branding.js';
import './resident-experience.css';

type User={name:string;email:string;contextId:string;contextName:string};
type Charge={id:string;description:string;amount:string|number;dueDate:string;status:string;invoiceUrl:string|null};
type Props={token:string;user:User;unit?:string|null;communityEnabled:boolean;voiceAvailable:boolean;onLogout:()=>void;onSaved:(v:{name:string;email:string})=>void;onSignedOut:()=>void;onSwitch:(id:string)=>void;switching:boolean};
type Tab='home'|'charges'|'openings'|'account'|'intercom'|'reservations'|'visits';
const statusLabel:Record<string,string>={PENDING:'Aguardando pagamento',OVERDUE:'Vencido',RECEIVED:'Pago',CONFIRMED:'Pago',REFUNDED:'Estornado',DELETED:'Cancelado'};
const dateLabel=(date:string)=>{const value=date.slice(0,10).split('-');return value.length===3?`${value[2]}/${value[1]}/${value[0]}`:date;};

export function ResidentExperience(p:Props){
 const {brand}=useBrand();const [tab,setTab]=useState<Tab>('home');
 const [charges,setCharges]=useState<Charge[]|null>(null),[openings,setOpenings]=useState(false),[chargeError,setChargeError]=useState(false);
 useEffect(()=>{let active=true;setTab('home');setCharges(null);setOpenings(false);setChargeError(false);
  fetch('/api/v1/portal/charges',{headers:{authorization:'Bearer '+p.token},credentials:'include',cache:'no-store'}).then(async r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{if(active)setCharges(Array.isArray(d.items)?d.items:[]);}).catch(()=>{if(active)setChargeError(true);});
  if(p.communityEnabled)fetch('/api/v1/portal/openings',{headers:{authorization:'Bearer '+p.token},credentials:'include',cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{if(active)setOpenings(Array.isArray(d?.items)&&d.items.length>0);}).catch(()=>{});
  return()=>{active=false;};
 },[p.token,p.communityEnabled]);
 const showCharges=charges!==null;
 const features=[...(openings?[{id:'openings',title:'Abrir acesso',description:'Veja a entrada e abra a porta autorizada',icon:'access',onOpen:()=>setTab('openings')}]:[]),...(p.voiceAvailable?[{id:'intercom',title:'Interfone',description:'Fale com a portaria',icon:'voip',onOpen:()=>setTab('intercom')}]:[]),...(p.communityEnabled?[{id:'reservations',title:'Reservar espaço',description:'Consulte e solicite reservas',icon:'reservations',onOpen:()=>setTab('reservations')},{id:'visits',title:'Convidar visitante',description:'Organize suas visitas',icon:'visitors',onOpen:()=>setTab('visits')}]:[]),...(showCharges?[{id:'charges',title:'Meus boletos',description:'Consulte suas cobranças',icon:'documents',onOpen:()=>setTab('charges')}]:[])];
 const tabs:{id:Tab;label:string;icon:string}[]=[{id:'home',label:'Início',icon:'spaces'},...(p.communityEnabled?[{id:'reservations' as const,label:'Reservas',icon:'reservations'}]:[]),...(openings?[{id:'openings' as const,label:'Acessos',icon:'access'}]:[]),...(p.communityEnabled?[{id:'visits' as const,label:'Convites',icon:'visitors'}]:[]),...(p.voiceAvailable?[{id:'intercom' as const,label:'Interfone',icon:'voip'}]:[]),...(showCharges?[{id:'charges' as const,label:'Boletos',icon:'documents'}]:[]),{id:'account',label:'Perfil',icon:'residents'}];
 return <main className="resident-shell resident-v2 resident-simple">
  <div className="resident-simple-context"><ContextSwitcher token={p.token} current={p.user.contextId} busy={p.switching} onSwitch={p.onSwitch} revision={0}/></div>
  <NodeVoiceCall key={p.user.contextId} token={p.token} visible={tab==='intercom'}/>
  {tab==='home'?<><ResidentHome name={p.user.name} building={brand.organization_name||p.user.contextName} unit={p.unit} logo={brand.logo_url} features={features} onAccount={()=>setTab('account')}/>{chargeError&&<p className="resident-simple-message" role="status">Não foi possível consultar seus boletos agora. Tente novamente mais tarde.</p>}</>:<div className="resident-simple-page"><button className="resident-simple-back" onClick={()=>setTab('home')}><span aria-hidden="true">←</span> Voltar ao início</button>
   {tab==='account'?<><div className="resident-simple-title"><span className="resident-simple-title-icon"><AppIcon name="residents" size={22}/></span><div><h1>Meu perfil</h1><p>Cuide dos seus dados de acesso.</p></div></div><MyAccount token={p.token} user={p.user} onSaved={p.onSaved} onSignedOut={p.onSignedOut}/><button className="resident-simple-signout" onClick={p.onLogout}><AppIcon name="logout"/> Sair da conta</button></>:tab==='openings'&&openings?<PortalOpenings token={p.token}/>:tab==='reservations'&&p.communityEnabled?<CommunityPortal token={p.token} view="reservations"/>:tab==='visits'&&p.communityEnabled?<CommunityPortal token={p.token} view="visits"/>:tab==='charges'&&showCharges?<><div className="resident-simple-title"><span className="resident-simple-title-icon"><AppIcon name="documents" size={22}/></span><div><h1>Meus boletos</h1><p>Suas cobranças neste espaço.</p></div></div><div className="resident-simple-charge-list">{charges!.length?charges!.map(item=><article className="resident-simple-charge" key={item.id}><div><h2>{item.description}</h2><p>Vencimento {dateLabel(item.dueDate)}</p><span>{statusLabel[item.status]||'Em acompanhamento'}</span></div><div className="resident-simple-charge-value"><strong>{Number(item.amount).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</strong>{item.invoiceUrl&&/^https:\/\/([a-z0-9-]+\.)*asaas\.com\//i.test(item.invoiceUrl)&&<a href={item.invoiceUrl} target="_blank" rel="noopener noreferrer">Ver cobrança <AppIcon name="arrow" size={16}/></a>}</div></article>):<p className="resident-simple-charge">Nenhuma cobrança vinculada ao seu cadastro neste espaço.</p>}</div></>:null}
  </div>}
  <nav className="resident-simple-nav" aria-label="Navegação principal">{tabs.map(item=><button key={item.id} onClick={()=>setTab(item.id)} aria-current={tab===item.id?'page':undefined}><AppIcon name={item.icon} size={22}/><span>{item.label}</span></button>)}</nav>
 </main>;
}
