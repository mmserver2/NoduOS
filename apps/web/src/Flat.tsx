import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {MyAccount} from './MyAccount.js';
import {AppIcon} from './AppIcon.js';

type User={id:string;name:string;email:string;contextName:string;role:string};
type Unit={id:string;code:string;name:string;floor?:string;status:string};
type Stay={id:string;unit_id:string;unit_code:string;unit_name:string;guest_name:string;document?:string;contact?:string;notes?:string;source:string;booking_reference?:string;check_in:string;check_out:string;guest_count:number;status:string;portaria_status:string};
type Manager={id:string;unit_code:string;name:string;email:string;status:string};
type Data={units:Unit[];stays:Stay[];managers:Manager[];metrics:{units:number;occupied:number;arrivalsToday:number;portariaPending:number}};
async function api<T>(path:string,token:string,init:RequestInit={}){
 const headers=new Headers(init.headers);if(init.body)headers.set('content-type','application/json');headers.set('authorization',`Bearer ${token}`);
 const response=await fetch('/api'+path,{...init,headers,credentials:'include'});const body=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(body.error?.message||'Não foi possível concluir.');return body as T;
}
const local=(date:string)=>new Date(date).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
const sourceLabel=(source:string)=>({airbnb:'Airbnb',booking:'Booking',direct:'Direto',other:'Outro'} as Record<string,string>)[source]||source;
function password(){const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';const bytes=crypto.getRandomValues(new Uint8Array(16));return 'Aa1!'+Array.from(bytes,x=>chars[x%chars.length]).join('');}

export function FlatWorkspace({token,role,notify}:{token:string;role:string;notify:(message:string)=>void}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState('');
 const unitKey=useRef(crypto.randomUUID()),stayKey=useRef(crypto.randomUUID());
 const [issued,setIssued]=useState<{email:string;password:string}|null>(null);
 const [unit,setUnit]=useState({code:'',name:'',floor:''});
 const [manager,setManager]=useState({name:'',email:'',temporaryPassword:password(),unitIds:[] as string[]});
 const [stay,setStay]=useState({unitId:'',guestName:'',document:'',contact:'',source:'airbnb',bookingReference:'',checkIn:'',checkOut:'',guestCount:'1',notes:''});
 const management=['owner','admin'].includes(role),portaria=['owner','admin','operator'].includes(role);
 const load=useCallback(async()=>{try{setData(await api<Data>('/v1/flat/dashboard',token));setError('');}catch(reason){setError(reason instanceof Error?reason.message:'Falha ao carregar o flat.');}},[token]);
 useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),30000);return()=>window.clearInterval(timer);},[load]);
 async function act(label:string,action:()=>Promise<Data>){setBusy(label);setError('');try{setData(await action());notify('Atualização concluída.');return true;}catch(reason){setError(reason instanceof Error?reason.message:'Não foi possível concluir.');return false;}finally{setBusy('');}}
 async function createUnit(e:FormEvent){e.preventDefault();if(await act('unit',()=>api('/v1/flat/units',token,{method:'POST',headers:{'idempotency-key':`flat-unit-${unitKey.current}`},body:JSON.stringify(unit)}))){unitKey.current=crypto.randomUUID();setUnit({code:'',name:'',floor:''});}}
 async function createManager(e:FormEvent){e.preventDefault();const details={email:manager.email,password:manager.temporaryPassword};setBusy('manager');setError('');try{await api<{id:string}>('/v1/flat/managers',token,{method:'POST',body:JSON.stringify(manager)});setIssued(details);setManager({name:'',email:'',temporaryPassword:password(),unitIds:[]});notify('Administradora criada.');void load();}catch(reason){setError(reason instanceof Error?reason.message:'Não foi possível concluir.');}finally{setBusy('');}}
 async function createStay(e:FormEvent){e.preventDefault();if(await act('stay',()=>api('/v1/flat/stays',token,{method:'POST',headers:{'idempotency-key':`flat-stay-${stayKey.current}`},body:JSON.stringify({...stay,guestCount:Number(stay.guestCount),checkIn:new Date(stay.checkIn).toISOString(),checkOut:new Date(stay.checkOut).toISOString()})}))){stayKey.current=crypto.randomUUID();setStay(current=>({...current,guestName:'',document:'',contact:'',bookingReference:'',notes:''}));}}
 async function status(item:Stay,next:string){await act(item.id,()=>api(`/v1/flat/stays/${item.id}`,token,{method:'PATCH',body:JSON.stringify({status:next})}));}
 if(!data&&!error)return <section className="panel"><p>Carregando panorama do flat…</p></section>;
 return <div className="flat-workspace">
  {error&&<div className="error" role="alert">{error}</div>}
  {issued&&<section className="panel"><p className="eyebrow">Credencial temporária</p><h2>Conta da administradora criada</h2><p>Entregue os dados por um meio seguro. No primeiro acesso, a senha deverá ser alterada.</p><p><strong>Login:</strong> {issued.email}</p><p><strong>Senha:</strong> <code>{issued.password}</code></p><button className="secondary" onClick={()=>setIssued(null)}>Já copiei; ocultar</button></section>}
  {data&&<>
   <div className="metric-grid">
    <article className="metric"><span>Unidades</span><strong>{data.metrics.units}</strong><small>cadastradas</small></article>
    <article className="metric"><span>Com check-in</span><strong>{data.metrics.occupied}</strong><small>conforme registros da portaria</small></article>
    <article className="metric"><span>Chegadas hoje</span><strong>{data.metrics.arrivalsToday}</strong><small>horário de Brasília</small></article>
    <article className="metric success"><span>Pendências da portaria</span><strong>{data.metrics.portariaPending}</strong><small>aguardando ciência</small></article>
   </div>
   {management&&<div className="content-grid flat-settings">
    <section className="panel"><p className="eyebrow">Estrutura</p><h2>Unidades do espaço</h2><p>A estrutura é definida pelo parceiro responsável. Solicite a ele a inclusão ou alteração de unidades.</p></section>
    <form className="panel" onSubmit={e=>void createManager(e)}><p className="eyebrow">Painel do cliente</p><h2>Criar administradora</h2>
     <label>Nome<input required minLength={2} maxLength={120} value={manager.name} onChange={e=>setManager({...manager,name:e.target.value})}/></label>
     <label>E-mail<input required type="email" value={manager.email} onChange={e=>setManager({...manager,email:e.target.value})}/></label>
     <label>Senha temporária<input required minLength={8} maxLength={128} value={manager.temporaryPassword} onChange={e=>setManager({...manager,temporaryPassword:e.target.value})}/></label>
     <fieldset className="flat-unit-picker"><legend>Unidades administradas</legend>{data.units.filter(item=>item.status==='active').map(item=><label className="check-label" key={item.id}><input type="checkbox" checked={manager.unitIds.includes(item.id)} onChange={e=>setManager({...manager,unitIds:e.target.checked?[...manager.unitIds,item.id]:manager.unitIds.filter(id=>id!==item.id)})}/>{item.code} · {item.name}</label>)}</fieldset>
     <button className="primary" disabled={Boolean(busy)||!manager.unitIds.length}>{busy==='manager'?'Criando…':'Criar acesso da administradora'}</button>
    </form>
   </div>}
   <div className="content-grid flat-operations">
    {role!=='operator'&&<form className="panel" onSubmit={e=>void createStay(e)}><p className="eyebrow">Nova hospedagem</p><h2>Cadastrar locatário</h2>
     <label>Unidade<select required value={stay.unitId} onChange={e=>setStay({...stay,unitId:e.target.value})}><option value="">Selecione</option>{data.units.filter(item=>item.status==='active').map(item=><option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
     <label>Nome do locatário<input required minLength={2} maxLength={120} value={stay.guestName} onChange={e=>setStay({...stay,guestName:e.target.value})}/></label>
     <div className="inline-fields"><label>Documento<input maxLength={80} value={stay.document} onChange={e=>setStay({...stay,document:e.target.value})}/></label><label>Contato<input maxLength={80} value={stay.contact} onChange={e=>setStay({...stay,contact:e.target.value})}/></label></div>
     <div className="inline-fields"><label>Origem<select value={stay.source} onChange={e=>setStay({...stay,source:e.target.value})}><option value="airbnb">Airbnb</option><option value="booking">Booking</option><option value="direct">Direto</option><option value="other">Outro</option></select></label><label>Código da reserva<input maxLength={100} value={stay.bookingReference} onChange={e=>setStay({...stay,bookingReference:e.target.value})}/></label></div>
     <div className="inline-fields"><label>Entrada<input required type="datetime-local" value={stay.checkIn} onChange={e=>setStay({...stay,checkIn:e.target.value})}/></label><label>Saída<input required type="datetime-local" value={stay.checkOut} onChange={e=>setStay({...stay,checkOut:e.target.value})}/></label></div>
     <label>Quantidade de hóspedes<input required type="number" min={1} max={30} value={stay.guestCount} onChange={e=>setStay({...stay,guestCount:e.target.value})}/></label>
     <label>Observações<textarea maxLength={1000} value={stay.notes} onChange={e=>setStay({...stay,notes:e.target.value})}/></label>
     <button className="primary" disabled={Boolean(busy)||!data.units.length}>{busy==='stay'?'Salvando…':'Cadastrar e enviar à portaria'}</button>
    </form>}
    <section className="panel table-panel"><div className="panel-heading"><div><p className="eyebrow">Portaria integrada</p><h2>Locatários e chegadas</h2></div><button className="secondary" onClick={()=>void load()}>Atualizar</button></div>
     {data.stays.length===0?<p className="help-text">Nenhuma hospedagem cadastrada. O cadastro da administradora aparecerá aqui automaticamente.</p>:<div className="flat-stay-list">{data.stays.map(item=><article key={item.id}>
      <div><strong>{item.guest_name}</strong><small>Unidade {item.unit_code} · {sourceLabel(item.source)}{item.booking_reference?` · ${item.booking_reference}`:''}</small><small>{local(item.check_in)} → {local(item.check_out)} · {item.guest_count} hóspede(s)</small>{item.document&&<small>Documento: {item.document}</small>}{item.contact&&<small>Contato: {item.contact}</small>}{item.notes&&<small>Observações: {item.notes}</small>}</div>
      <div className="flat-status"><span className="setup-pill">{item.portaria_status==='pending'?'Portaria pendente':item.portaria_status==='acknowledged'?'Recebido pela portaria':'Cancelado'}</span><small>{({scheduled:'Programada',checked_in:'Hospedado',checked_out:'Finalizada',cancelled:'Cancelada'} as Record<string,string>)[item.status]}</small></div>
      <div className="action-row">{portaria&&item.portaria_status==='pending'&&item.status!=='cancelled'&&<button className="secondary" disabled={Boolean(busy)} onClick={()=>void status(item,'acknowledged')}>Confirmar ciência</button>}{portaria&&item.status==='scheduled'&&<button className="secondary" disabled={Boolean(busy)} onClick={()=>void status(item,'checked_in')}>Check-in</button>}{portaria&&item.status==='checked_in'&&<button className="secondary" disabled={Boolean(busy)} onClick={()=>void status(item,'checked_out')}>Check-out</button>}{role!=='operator'&&item.status==='scheduled'&&<button className="danger-button" disabled={Boolean(busy)} onClick={()=>void status(item,'cancelled')}>Cancelar</button>}</div>
     </article>)}</div>}
    </section>
   </div>
   {management&&<section className="panel"><p className="eyebrow">Administradoras</p><h2>Acessos por unidade</h2>{data.managers.length===0?<p className="help-text">Nenhuma administradora vinculada.</p>:<div className="flat-manager-grid">{data.managers.map(item=><article key={item.id}><strong>{item.name}</strong><small>{item.email}</small><span>Unidade {item.unit_code}</span></article>)}</div>}</section>}
  </>}
 </div>;
}
export function FlatClientPortal({token,user,onLogout,onSaved,onSignedOut}:{token:string;user:User;onLogout:()=>void;onSaved:(value:{name:string;email:string})=>void;onSignedOut:()=>void}){
 const [tab,setTab]=useState<'stays'|'profile'>('stays'),[notice,setNotice]=useState('');
 return <main className="flat-client-shell"><header className="flat-client-header"><div><p className="eyebrow">PAINEL DA ADMINISTRADORA</p><h1>{user.contextName}</h1><p>Cadastre os locatários das unidades sob sua responsabilidade.</p></div><button className="resident-avatar" aria-label="Abrir minha conta" onClick={()=>setTab('profile')}>{user.name.slice(0,2).toUpperCase()}</button></header>
  {notice&&<div className="notice" role="status">{notice}</div>}{tab==='stays'?<FlatWorkspace token={token} role={user.role} notify={setNotice}/>:<section className="flat-profile"><MyAccount token={token} user={user} onSaved={onSaved} onSignedOut={onSignedOut}/><button className="secondary" onClick={onLogout}>Sair da conta</button></section>}
  <nav className="resident-nav" aria-label="Navegação da administradora"><button className={tab==='stays'?'active':''} onClick={()=>setTab('stays')}><AppIcon name="reservations" size={18}/>Hospedagens</button><button className={tab==='profile'?'active':''} onClick={()=>setTab('profile')}><AppIcon name="settings" size={18}/>Minha conta</button></nav>
 </main>;
}
