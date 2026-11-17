import {useEffect,useRef,useState,type FormEvent} from 'react';

// The fragment never reaches the web server. Remove it from browser history
// immediately and keep the bearer secret only in this component's memory.
export function CommunityVisitActivation(){
 const [secret,setSecret]=useState(()=>new URLSearchParams(window.location.hash.slice(1)).get('convite')||'');
 const [name,setName]=useState(''),[contact,setContact]=useState(''),[error,setError]=useState(''),[done,setDone]=useState(false),[busy,setBusy]=useState(false);
 const requestKey=useRef(crypto.randomUUID());
 useEffect(()=>{history.replaceState(null,'',location.pathname);},[]);
 async function submit(event:FormEvent){
  event.preventDefault();setBusy(true);setError('');
  try{
   const response=await fetch('/api/v1/community/visit/register',{method:'POST',credentials:'include',headers:{'content-type':'application/json','x-noduos-csrf':'1','idempotency-key':`visit-register-${requestKey.current}`},body:JSON.stringify({token:secret,name,contact})});
   const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error?.message||'Não foi possível concluir.');
   setSecret('');setDone(true);
  }catch(reason){setError(reason instanceof Error?reason.message:'Não foi possível concluir.');}finally{setBusy(false);}
 }
 return <main className="center-screen"><form className="login-card" onSubmit={event=>void submit(event)}>
  <p className="eyebrow">Cadastro de visitante</p><h1>{done?'Cadastro recebido':'Preencha seus dados'}</h1>
  {done?<><p>Seu cadastro foi recebido. A liberação de entrada depende das regras do local e da confirmação do equipamento.</p><p>Este cadastro não é uma credencial de entrada.</p></>:<>
   <p>Este link é pessoal, tem prazo e não abre portas. Os dados serão enviados ao espaço que fez o convite.</p>
   {!secret&&<p role="alert">Abra o link completo enviado pelo responsável.</p>}{error&&<p className="error" role="alert">{error}</p>}
   <label>Nome completo<input required maxLength={120} autoComplete="name" value={name} onChange={event=>setName(event.target.value)}/></label>
   <label>Contato (opcional)<input maxLength={80} autoComplete="tel" value={contact} onChange={event=>setContact(event.target.value)}/></label>
   <button className="primary" disabled={busy||!secret}>{busy?'Enviando…':'Enviar cadastro'}</button>
  </>}
 </form></main>;
}
