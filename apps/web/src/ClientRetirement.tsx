import {useEffect,useRef,useState} from 'react';
type Plan={name:string;stage:string|null;counts:{people:number;spaces:number;devices:number;tunnels:number;pendingFacials:number};blocked:boolean;message:string|null;routerCleanup:Array<{tunnelId:string;script:string}>};
export function ClientRetirement({item,token,onChanged}:{item:{id:string;name:string};token:string;onChanged:()=>Promise<void>}){
 const [open,setOpen]=useState(false),[plan,setPlan]=useState<Plan|null>(null),[confirmation,setConfirmation]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const running=useRef(false);useEffect(()=>()=>{running.current=false;},[]);
 async function request(action?:'begin'|'advance'){
  const response=await fetch('/api/v1/hierarchy/'+item.id+'/retirement',{method:action?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json','x-noduos-csrf':'1','idempotency-key':'retirement-'+crypto.randomUUID()},...(action?{body:JSON.stringify({action,confirmation})}:{})});
  const data=await response.json();if(!response.ok)throw Error(data.error?.message||'Não foi possível continuar o encerramento.');return data as Plan;
 }
 async function inspect(){setOpen(true);setBusy(true);setError('');try{setPlan(await request());}catch(e){setError(e instanceof Error?e.message:'Falha ao consultar.');}finally{setBusy(false);}}
 async function advance(){
  running.current=true;setBusy(true);setError('');
  try{let next=await request('begin');setPlan(next);while(running.current&&next.stage!=='completed'){
   next=await request('advance');setPlan(next);if(next.blocked)break;
   await new Promise(resolve=>setTimeout(resolve,1000));
  }}catch(e){setError(e instanceof Error?e.message:'Falha no encerramento.');}finally{running.current=false;setBusy(false);}
 }
 const labels:Record<string,string>={revoking:'Confirmando a revogação nos faciais',devices:'Removendo equipamentos e vínculos de vídeo',network:'Retirando a conexão do servidor',completed:'Cliente encerrado'};
 return <div className="client-retirement"><button className="danger" disabled={busy} onClick={()=>void inspect()}>Encerrar cliente com dependências</button>{open&&<section className="panel" aria-label="Encerramento do cliente">
  <h3>Encerrar {item.name}</h3><p>Os acessos serão suspensos. A remoção dos equipamentos só continuará após confirmar a revogação nos faciais. Espaços, cadastros e histórico ficam preservados no ambiente encerrado.</p>
  {plan&&<><p>{plan.counts.people} pessoas · {plan.counts.spaces} espaços · {plan.counts.devices} equipamentos · {plan.counts.tunnels} conexões</p>
   {plan.stage&&<p role="status">{labels[plan.stage]} · {plan.counts.pendingFacials} revogações pendentes</p>}
   {plan.message&&<p className="error" role="alert">{plan.message}</p>}
   {plan.stage!=='completed'&&<><label>Digite “{item.name}” para confirmar<input value={confirmation} disabled={busy} onChange={e=>setConfirmation(e.target.value)} autoComplete="off"/></label><button className="danger" disabled={busy||confirmation!==item.name} onClick={()=>void advance()}>{busy?'Processando…':plan.stage?'Continuar encerramento':'Confirmar encerramento'}</button></>}
   {plan.routerCleanup.length>0&&<div><p>Na MikroTik, execute a limpeza abaixo antes de instalar o cadastro novo. Ela retira a conexão WireGuard e o recuperador antigos, preservando WAN e SIP. A configuração do novo túnel deverá ser aplicada depois.</p>{plan.routerCleanup.map(c=><details key={c.tunnelId}><summary>Comando para a MikroTik</summary><textarea readOnly rows={7} aria-label="Limpeza do recuperador antigo" value={c.script}/><button className="secondary" onClick={()=>void navigator.clipboard.writeText(c.script)}>Copiar comando</button></details>)}</div>}
   {plan.stage==='completed'&&<><p>O cliente saiu da operação. A retirada das câmeras no Frigate ocorre pela sincronização automática; confira a conclusão antes de validar o novo cadastro.</p><button className="secondary" onClick={()=>void onChanged()}>Atualizar lista</button></>}
  </>}{error&&<p className="error" role="alert">{error}</p>}
  <button className="secondary" onClick={()=>{running.current=false;if(!busy)setOpen(false);}}>{busy?'Acompanhar depois':'Fechar'}</button>
 </section>}</div>;
}
