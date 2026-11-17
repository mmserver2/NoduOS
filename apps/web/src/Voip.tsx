import {useEffect,useRef,useState,type FormEvent} from 'react';
import {AppIcon} from './AppIcon.js';
import {Dialog,StatusBadge,SearchField,EmptyState,StatStrip} from './UI.js';
import './voip.css';

type Person={id:string;name:string;unit_id:string;unit_name:string};
type Registration={id:string;display_name:string;dial_code:string;mobile:string;status:string;created_at:string;version:number};
type ActiveRoute={unitId:string;unitName:string;personId:string;extension:string;status:string};
type Overview={pilot:ActiveRoute[];pending:Registration[];provisioningMode:'registration'};
type Desk={id:string|null;name:string;userId:string;endpoint:string;status:'active'|'pending'};
type DeskCandidate={id:string;name:string};

async function api(token:string,path:string,init:RequestInit={}){
 const response=await fetch('/api'+path,{...init,credentials:'include',headers:{authorization:'Bearer '+token,...(init.body?{'content-type':'application/json','x-noduos-csrf':'1'}:{}),...init.headers}});
 const data=await response.json();
 if(!response.ok)throw Object.assign(Error(data.error?.message||'Não foi possível concluir.'),{status:response.status});
 return data;
}

function formatDate(value:string){try{return new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'short'}).format(new Date(value));}catch{return 'Agora';}}
function matches(query:string,...values:string[]){if(!query.trim())return true;const q=query.trim().toLowerCase();return values.some(v=>v.toLowerCase().includes(q));}

export function VoipPage({token,canWrite}:{token:string;canWrite:boolean}){
 const [data,setData]=useState<Overview|null>(null),[people,setPeople]=useState<Person[]>([]),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[personId,setPerson]=useState('');
 const [section,setSection]=useState<'units'|'desks'>('units'),[query,setQuery]=useState('');
 const key=useRef<string|null>(null),submitted=useRef<string|null>(null);
 async function load(){const [overview,options]=await Promise.all([api(token,'/v1/voip'),api(token,'/v1/voip/options')]);setData(overview);setPeople(options.people);}
 useEffect(()=>{let active=true;setData(null);load().catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[token]);
 async function create(event:FormEvent<HTMLFormElement>){
  event.preventDefault();const form=event.currentTarget,fields=new FormData(form),person=people.find(p=>p.id===personId);if(!person)return;
  const body={name:String(fields.get('name')||''),personId:person.id,unitId:person.unit_id,dialCode:String(fields.get('dialCode')||''),countryCode:String(fields.get('countryCode')||'55'),mobile:String(fields.get('mobile')||'')};
  const encoded=JSON.stringify(body);setBusy(true);setError('');setNotice('');
  try{if(submitted.current&&submitted.current!==encoded)throw Error('Revise os dados antes de enviar outro pedido.');submitted.current=encoded;key.current??='voip-extension-'+crypto.randomUUID();await api(token,'/v1/voip/extensions',{method:'POST',headers:{'idempotency-key':key.current},body:encoded});key.current=null;submitted.current=null;form.reset();setPerson('');setNotice('Unidade preparada. Assim que a central confirmar a ativação, o morador receberá chamadas no portal e no celular de contingência.');await load();}
  catch(e){if(e&&typeof e==='object'&&'status' in e&&typeof e.status==='number'&&e.status>=400&&e.status<500){key.current=null;submitted.current=null;}setError(e instanceof Error?e.message:'Não foi possível preparar a unidade.');}finally{setBusy(false);}
 }
 const [editingUnit,setEditingUnit]=useState<ActiveRoute|null>(null),[phones,setPhones]=useState<string[]>([]);
 async function editPhones(route:ActiveRoute){setBusy(true);setError('');try{const result=await api(token,'/v1/voip/units/'+route.unitId+'/contingency');setPhones(result.numbers);setEditingUnit(route);}catch(e){setError(e instanceof Error?e.message:'Não foi possível consultar os telefones.');}finally{setBusy(false);}}
 async function savePhones(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!editingUnit)return;setBusy(true);setError('');try{await api(token,'/v1/voip/units/'+editingUnit.unitId+'/contingency',{method:'PUT',body:JSON.stringify({numbers:phones.map(value=>value.trim()).filter(Boolean)})});setNotice('Telefones de contingência atualizados.');setEditingUnit(null);}catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar os telefones.');}finally{setBusy(false);}}
 const [desks,setDesks]=useState<Desk[]>([]),[deskUsers,setDeskUsers]=useState<DeskCandidate[]>([]),[deskUser,setDeskUser]=useState(''),[desksLoaded,setDesksLoaded]=useState(false);
 async function loadDesks(){setBusy(true);setError('');try{const [list,candidates]=await Promise.all([api(token,'/v1/voip/desks'),api(token,'/v1/voip/desk-candidates')]);setDesks(list.desks);setDeskUsers(candidates.users);setDesksLoaded(true);}catch(e){setError(e instanceof Error?e.message:'Não foi possível consultar as portarias.');}finally{setBusy(false);}}
 useEffect(()=>{if(section==='desks'&&!desksLoaded)void loadDesks();},[section,desksLoaded]);
 async function createDesk(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=event.currentTarget,fields=new FormData(form);setBusy(true);setError('');try{await api(token,'/v1/voip/desks',{method:'POST',body:JSON.stringify({name:String(fields.get('deskName')||''),userId:deskUser})});form.reset();setDeskUser('');setNotice('Portaria cadastrada e aguardando confirmação da central.');await loadDesks();}catch(e){setError(e instanceof Error?e.message:'Não foi possível cadastrar a portaria.');}finally{setBusy(false);}}
 const cancellations=useRef(new Map<string,string>());
 async function cancel(row:Registration){setBusy(true);setError('');setNotice('');try{let requestKey=cancellations.current.get(row.id);if(!requestKey){requestKey='voip-cancel-'+crypto.randomUUID();cancellations.current.set(row.id,requestKey);}await api(token,'/v1/voip/extensions/'+row.id+'/cancel',{method:'POST',headers:{'idempotency-key':requestKey},body:JSON.stringify({version:row.version})});cancellations.current.delete(row.id);setNotice('Preparação cancelada. Nenhuma chamada será direcionada para esta unidade.');await load();}catch(e){setError(e instanceof Error?e.message:'Não foi possível cancelar.');}finally{setBusy(false);}}
 const active=data?.pilot||[],pending=data?.pending.filter(item=>item.status==='pending'||item.status==='provisioning')||[];
 const activeFiltered=active.filter(route=>matches(query,route.unitName,route.extension));
 const pendingFiltered=pending.filter(row=>matches(query,row.display_name,row.dial_code));

 return <div className="voip-workspace">
  {error&&<p className="error" role="alert">{error}</p>}
  {notice&&<p className="notice" role="status">{notice}</p>}

  <StatStrip items={[
   {label:active.length===1?'Unidade ativa':'Unidades ativas',value:active.length,icon:'voip',tone:active.length?'success':''},
   {label:'Em preparação',value:pending.length,icon:'clock'},
  ]}/>

  <section className="panel">
   <div className="panel-heading">
    <div className="segmented-tabs" aria-label="Seção da interfonia">
     <button type="button" aria-pressed={section==='units'} onClick={()=>setSection('units')}><AppIcon name="people" size={15}/>Unidades</button>
     {canWrite&&<button type="button" aria-pressed={section==='desks'} onClick={()=>setSection('desks')}><AppIcon name="devices" size={15}/>Portarias</button>}
    </div>
    <button className="secondary" disabled={busy} onClick={()=>void (section==='desks'?loadDesks():load()).catch(e=>setError(e instanceof Error?e.message:'Falha ao atualizar.'))}><AppIcon name="refresh" size={15}/>Atualizar</button>
   </div>

   <details className="voip-explainer"><summary>Como funciona uma chamada</summary><ol><li>A portaria ou o painel externo chama o número da unidade.</li><li>O portal do morador toca por até 20 segundos, com áudio seguro.</li><li>Sem resposta, a ligação segue para o celular de apoio cadastrado.</li></ol></details>

   {section==='units'?<div className="content-grid">
    {canWrite?<form className="panel" onSubmit={e=>void create(e)}>
     <h2>Preparar unidade</h2>
     <p className="help-text">Escolha uma pessoa já vinculada ao portal. A ativação só é concluída depois da confirmação da central.</p>
     <fieldset disabled={busy}>
      <label>Como a portaria deve identificar esta unidade<input name="name" required minLength={2} maxLength={120} placeholder="Ex.: Atendimento da unidade 204"/></label>
      <label>Quem atende<select required value={personId} onChange={e=>setPerson(e.target.value)}><option value="">Escolha o morador responsável</option>{people.map(person=><option key={person.id} value={person.id}>{person.unit_name} · {person.name}</option>)}</select></label>
      <label>Número chamado pela portaria<input name="dialCode" required inputMode="numeric" pattern="[0-9]{1,6}" maxLength={6} placeholder="Ex.: 204"/></label>
      <label>País<select name="countryCode" defaultValue="55"><option value="55">Brasil (+55)</option><option value="1">EUA e Canadá (+1)</option><option value="351">Portugal (+351)</option><option value="54">Argentina (+54)</option><option value="44">Reino Unido (+44)</option></select></label>
      <label>Celular de contingência<input name="mobile" required type="tel" maxLength={24} placeholder="DDD e número"/></label>
      <p className="help-text">O telefone fica protegido e só será usado se não houver atendimento no portal. Ligações internacionais dependem de habilitação da operadora.</p>
      <button className="primary" disabled={busy||!people.length}>{busy?'Preparando…':'Preparar unidade'}</button>
     </fieldset>
    </form>:<p className="help-text">Seu perfil pode acompanhar a interfonia. A preparação de unidades exige permissão de administração.</p>}

    <div>
     <SearchField value={query} onChange={setQuery} placeholder="Buscar por unidade ou ramal"/>
     {!data?<p className="help-text" role="status">Consultando a central…</p>:<>
      <ul className="voip-list">
       {activeFiltered.map(route=><li className="voip-row" key={route.extension}>
        <span className="voip-chip">{route.extension}</span>
        <div><strong>{route.unitName}</strong><small>Portal e celular de apoio</small></div>
        <StatusBadge status="active" label="Ativa"/>
        {canWrite&&<button type="button" className="text-button" disabled={busy} onClick={()=>void editPhones(route)}><AppIcon name="edit" size={14}/>Telefones</button>}
       </li>)}
      </ul>
      {!activeFiltered.length&&<EmptyState icon="voip" title={active.length?'Nada encontrado':'Nenhuma unidade ativa ainda'} detail={active.length?'Ajuste a busca para ver outras unidades.':'Prepare a primeira unidade acima para iniciar a ativação com a central.'}/>}

      <h3 className="voip-subhead">Em preparação <small>{pending.length}</small></h3>
      <ul className="voip-list">
       {pendingFiltered.map(row=><li className="voip-row" key={row.id}>
        <span className="voip-chip voip-chip-pending">{row.dial_code}</span>
        <div><strong>{row.display_name}</strong><small>Solicitado em {formatDate(row.created_at)}</small></div>
        <StatusBadge status="pending" label={row.status==='provisioning'?'Ativando':'Aguardando'}/>
        {canWrite&&<button type="button" className="icon-button danger-icon" title="Cancelar preparação" aria-label={'Cancelar preparação de '+row.display_name} disabled={busy} onClick={()=>void cancel(row)}><AppIcon name="trash" size={15}/></button>}
       </li>)}
      </ul>
      {!pendingFiltered.length&&<p className="help-text">{pending.length?'Nada encontrado para essa busca.':'Nenhuma unidade aguardando ativação.'}</p>}
     </>}
    </div>
   </div>:<div className="content-grid">
    <form className="panel" onSubmit={e=>void createDesk(e)}>
     <h2>Nova portaria</h2>
     <p className="help-text">Vincule uma conta autorizada deste espaço. A portaria ficará em preparação até ser confirmada pela central.</p>
     <fieldset disabled={busy}>
      <label>Nome da portaria<input name="deskName" required minLength={2} maxLength={120} placeholder="Ex.: Portaria principal"/></label>
      <label>Conta que usará a portaria<select required value={deskUser} onChange={e=>setDeskUser(e.target.value)}><option value="">Escolha uma conta autorizada</option>{deskUsers.map(user=><option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
      <button className="primary" disabled={busy||!deskUser}>Cadastrar portaria</button>
     </fieldset>
    </form>
    <div>
     <ul className="voip-list">{desks.map(desk=><li className="voip-row" key={desk.id||desk.endpoint}>
      <span className="voip-chip"><AppIcon name="devices" size={16}/></span>
      <div><strong>{desk.name}</strong><small>{deskUsers.find(user=>user.id===desk.userId)?.name||'Conta vinculada'}</small></div>
      <StatusBadge status={desk.status} label={desk.status==='active'?'Ativa':'Aguardando'}/>
     </li>)}</ul>
     {!desks.length&&<EmptyState icon="devices" title="Nenhuma portaria cadastrada" detail="Cadastre a primeira portaria para liberar o atendimento deste ambiente."/>}
    </div>
   </div>}
  </section>

  {editingUnit&&<Dialog title={'Telefones de apoio · '+editingUnit.unitName} description="Após tentar o aplicativo, a central liga para os números na ordem informada. Inclua o código do país, por exemplo +55." onClose={()=>{if(!busy)setEditingUnit(null);}}>
   <form onSubmit={e=>void savePhones(e)}>
    {error&&<p className="error" role="alert">{error}</p>}
    <fieldset disabled={busy}>
     {phones.map((number,index)=><label key={index} className="voip-phone-row">Telefone {index+1}<input type="tel" value={number} onChange={e=>setPhones(current=>current.map((value,i)=>i===index?e.target.value:value))} placeholder="+5583999999999"/><button type="button" className="icon-button" aria-label={'Remover telefone '+(index+1)} onClick={()=>setPhones(current=>current.filter((_,i)=>i!==index))}><AppIcon name="close" size={14}/></button></label>)}
     {phones.length<5&&<button type="button" className="text-button" onClick={()=>setPhones(current=>[...current,''])}><AppIcon name="plus" size={14}/>Adicionar telefone</button>}
    </fieldset>
    <div className="dialog-actions"><button type="button" className="secondary" onClick={()=>setEditingUnit(null)}>Cancelar</button><button className="primary">Salvar telefones</button></div>
   </form>
  </Dialog>}
 </div>;
}
