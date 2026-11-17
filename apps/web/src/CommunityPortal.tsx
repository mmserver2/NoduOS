import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {AppIcon} from './AppIcon.js';

type Place={id:string;name:string;capacity:number|null;canReserve:boolean;canInvite:boolean};
type Reservation={id:string;location_name:string;starts_at:string;ends_at:string;people_count:number;status:string};
type Visit={id:string;visitor_name:string;location_name:string;starts_at:string;ends_at:string;status:string};
type Binding={id:string;role_name:string;space_name:string;can_invite:boolean;valid_from:string;valid_until:string|null};
async function api<T>(token:string,path:string,init:RequestInit={}){
 const headers=new Headers(init.headers);headers.set('authorization',`Bearer ${token}`);
 if(init.body){headers.set('content-type','application/json');headers.set('x-noduos-csrf','1');}
 const response=await fetch('/api'+path,{...init,headers,credentials:'include'}),data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error?.message||'Não foi possível concluir.');return data as T;
}
const local=(value:string)=>new Date(value).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});

// Staged component; a reservation request is deliberately not described as a
// confirmed booking or as a physical credential.
export function CommunityPortal({token,view='all'}:{token:string;view?:'all'|'reservations'|'visits'}){
 const [places,setPlaces]=useState<Place[]>([]),[bindings,setBindings]=useState<Binding[]>([]),[reservations,setReservations]=useState<Reservation[]>([]),[visits,setVisits]=useState<Visit[]>([]),[link,setLink]=useState(''),[linkVisitId,setLinkVisitId]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const key=useRef<string|null>(null),inviteKey=useRef<string|null>(null);
 const cancelKeys=useRef<Record<string,string>>({});
 const withdrawalKeys=useRef<Record<string,string>>({});
 const reservationPayload=useRef<{locationId:string;start:string;end:string;people:number}|null>(null);
 const invitePayload=useRef<{locationId:string;visitorName:string;start:string;end:string;tokenExpiresAt:string}|null>(null);
 const load=useCallback(async()=>{
  const [options,ownBindings,bookings,visitorItems]=await Promise.all([api<{items:Place[]}>(token,'/v1/community/me/options'),api<{items:Binding[]}>(token,'/v1/community/me/bindings'),api<{items:Reservation[]}>(token,'/v1/community/me/reservations'),api<{items:Visit[]}>(token,'/v1/community/me/visits')]);
  setPlaces(options.items);setBindings(ownBindings.items);setReservations(bookings.items);setVisits(visitorItems.items);
 },[token]);
 useEffect(()=>{let active=true;load().catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'Não foi possível carregar.');});return()=>{active=false;};},[load]);
 async function reserve(event:FormEvent<HTMLFormElement>){
  event.preventDefault();const form=event.currentTarget,fields=new FormData(form);setBusy(true);setNotice('');setError('');
  try{
   const start=new Date(String(fields.get('start'))),end=new Date(String(fields.get('end')));
   if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)throw new Error('Confira o horário de início e término.');
   const payload={locationId:String(fields.get('location')||''),start:start.toISOString(),end:end.toISOString(),people:Number(fields.get('people'))};
   if(reservationPayload.current&&Object.entries(payload).some(([name,value])=>reservationPayload.current?.[name as keyof typeof payload]!==value))throw new Error('Confira a lista de reservas e tente novamente com os mesmos dados da solicitação anterior.');
   reservationPayload.current=payload;
   const requestKey=key.current||(key.current=crypto.randomUUID());
   await api(token,'/v1/community/me/reservations',{method:'POST',headers:{'idempotency-key':`community-reservation-${requestKey}`},body:JSON.stringify(payload)});
   key.current=null;reservationPayload.current=null;form.reset();setNotice('Solicitação registrada. Aguarde a confirmação do gestor; ela ainda não libera acesso físico.');
   try{await load();}catch{setError('Sua solicitação foi salva, mas a lista não pôde ser atualizada. Recarregue a página.');}
  }catch(reason){setError(reason instanceof Error?reason.message:'Não foi possível solicitar a reserva.');}finally{setBusy(false);}
 }
 async function invite(event:FormEvent<HTMLFormElement>){
  event.preventDefault();const form=event.currentTarget,fields=new FormData(form);setBusy(true);setNotice('');setError('');setLink('');setLinkVisitId('');
  try{
   const start=new Date(String(fields.get('start'))),end=new Date(String(fields.get('end')));
   if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)throw new Error('Confira o horário de início e término.');
   const values={locationId:String(fields.get('location')||''),visitorName:String(fields.get('visitorName')||''),start:start.toISOString(),end:end.toISOString()};
   if(invitePayload.current&&Object.entries(values).some(([name,value])=>invitePayload.current?.[name as keyof typeof values]!==value))throw new Error('Confira a lista de visitas e tente novamente com os mesmos dados da solicitação anterior.');
   const expiry=new Date(Math.min(end.getTime(),Date.now()+48*60*60*1000-1000));
   const payload=invitePayload.current||(invitePayload.current={...values,tokenExpiresAt:expiry.toISOString()});
   const requestKey=inviteKey.current||(inviteKey.current=crypto.randomUUID());
   const result=await api<{id:string;activationPath:string}>(token,'/v1/community/me/visits',{method:'POST',headers:{'idempotency-key':`community-visit-${requestKey}`},body:JSON.stringify(payload)});
   inviteKey.current=null;invitePayload.current=null;form.reset();setLink(window.location.origin+result.activationPath);setLinkVisitId(result.id);setNotice('Convite criado. Compartilhe o link apenas com a pessoa convidada.');
   try{await load();}catch{setError('O convite foi salvo, mas a lista não pôde ser atualizada. Guarde o link exibido.');}
  }catch(reason){setError(reason instanceof Error?reason.message:'Não foi possível criar o convite.');}finally{setBusy(false);}
 }
 async function cancelInvite(id:string){
  setBusy(true);setError('');setNotice('');
  try{
   const requestKey=cancelKeys.current[id]||(cancelKeys.current[id]=crypto.randomUUID());
   await api(token,`/v1/community/me/visits/${id}/cancel`,{method:'POST',headers:{'idempotency-key':`community-cancel-${requestKey}`},body:'{}'});
   delete cancelKeys.current[id];if(linkVisitId===id){setLink('');setLinkVisitId('');}setNotice('Visita cancelada. A remoção de eventual credencial física depende de confirmação do equipamento.');
   try{await load();}catch{setError('O cancelamento foi salvo, mas a lista não pôde ser atualizada. Recarregue a página.');}
  }catch(reason){setError(reason instanceof Error?reason.message:'Não foi possível cancelar.');}finally{setBusy(false);}
 }
 async function withdrawReservation(id:string){
  setBusy(true);setError('');setNotice('');
  try{
   const requestKey=withdrawalKeys.current[id]||(withdrawalKeys.current[id]=crypto.randomUUID());
   await api(token,`/v1/community/me/reservations/${id}/withdraw`,{method:'POST',headers:{'idempotency-key':`community-withdraw-${requestKey}`},body:'{}'});
   delete withdrawalKeys.current[id];setNotice('Solicitação retirada.');
   try{await load();}catch{setError('A solicitação foi retirada, mas a lista não pôde ser atualizada. Recarregue a página.');}
  }catch(reason){setError(reason instanceof Error?reason.message:'Não foi possível retirar a solicitação.');}finally{setBusy(false);}
 }
 return <div className="community-portal">
  {view!=='all'&&<><h2>{view==='visits'?'Meus convites':'Minhas reservas'}</h2><p className="portal-section-intro">{view==='visits'?'Defina quem vem, para onde e por quanto tempo.':'Um espaço para cada momento. Escolha a área e o período.'}</p></>}
  {error&&<p className="error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {view==='all'&&<section className="resident-card"><h2>Meus vínculos</h2>{bindings.length?bindings.map(item=><article key={item.id}><strong>{item.space_name}</strong><p>{item.role_name}{item.can_invite?' · responsável por convites':''}</p><p>Desde {local(item.valid_from)}{item.valid_until?` até ${local(item.valid_until)}`:''}</p></article>):<p>Nenhum vínculo ativo encontrado neste espaço.</p>}</section>}
  {view!=='visits'&&<><section className="resident-card"><p className="eyebrow"><AppIcon name="reservations" size={12}/> Planeje seu uso</p><h2>Solicitar reserva</h2><p>Escolha uma área e um período. A disponibilidade será verificada no envio.</p>
   {places.some(item=>item.canReserve)?<form onSubmit={e=>void reserve(e)}>
    <label>Área<select name="location" required defaultValue=""><option value="">Selecione</option>{places.filter(item=>item.canReserve).map(item=><option key={item.id} value={item.id}>{item.name}{item.capacity?` · até ${item.capacity} pessoas`:''}</option>)}</select></label>
    <label>Início<input name="start" type="datetime-local" required/></label><label>Término<input name="end" type="datetime-local" required/></label><label>Pessoas<input name="people" type="number" min="1" max="100000" defaultValue="1" required/></label><button className="primary" disabled={busy}>{busy?'Enviando…':'Solicitar reserva'}</button>
   </form>:<p>Nenhuma área disponível para solicitação no momento.</p>}
  </section>
  <section className="resident-card"><h2>Minhas reservas</h2>{reservations.length?reservations.map(item=><article key={item.id}><strong>{item.location_name}</strong><p>{local(item.starts_at)} até {local(item.ends_at)} · {item.people_count} pessoa(s)</p><p>{({pending:'Aguardando confirmação',confirmed:'Confirmada',cancelled:'Cancelada',expired:'Expirada'} as Record<string,string>)[item.status]||'Estado indisponível'}</p>{item.status==='pending'&&<button type="button" className="secondary" disabled={busy} onClick={()=>void withdrawReservation(item.id)}>Retirar solicitação</button>}</article>):<p>Você ainda não tem solicitações de reserva.</p>}</section>
  </>}{view!=='reservations'&&<><section className="resident-card"><p className="eyebrow"><AppIcon name="visitors" size={12}/> Receba uma visita</p><h2>Convidar visitante</h2><p>O link serve para cadastro e expira em até 48 horas ou no fim da visita. Ele não abre portas.</p>
   {places.some(item=>item.canInvite)?<form onSubmit={e=>void invite(e)}><label>Seu espaço<select name="location" required defaultValue=""><option value="">Selecione</option>{places.filter(item=>item.canInvite).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Nome do visitante<input name="visitorName" required maxLength={120}/></label><label>Início da visita<input name="start" type="datetime-local" required/></label><label>Fim da visita<input name="end" type="datetime-local" required/></label><button className="primary" disabled={busy}>Gerar convite</button></form>:<p>Você não possui autorização para convidar no momento.</p>}
   {link&&<><label>Link privado<input readOnly value={link} onFocus={event=>event.target.select()}/></label><button type="button" className="secondary" onClick={()=>void navigator.clipboard.writeText(link).then(()=>setNotice('Link copiado. Compartilhe diretamente com o visitante.')).catch(()=>setError('Selecione e copie o link manualmente.'))}>Copiar link</button></>}
  </section>
  <section className="resident-card"><h2>Minhas visitas</h2>{visits.length?visits.map(item=><article key={item.id}><strong>{item.visitor_name}</strong><p>{item.location_name} · {local(item.starts_at)} até {local(item.ends_at)}</p><p>{({invited:'Convite criado',registered:'Cadastro recebido; acesso não instalado',cancelled:'Cancelada',expired:'Expirada'} as Record<string,string>)[item.status]||'Estado indisponível'}</p>{['invited','registered'].includes(item.status)&&<button type="button" className="secondary" disabled={busy} onClick={()=>void cancelInvite(item.id)}>Cancelar visita</button>}</article>):<p>Você ainda não possui visitas cadastradas.</p>}</section>
 </>}</div>;
}
