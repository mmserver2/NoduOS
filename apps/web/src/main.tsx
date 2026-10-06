import { StrictMode, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { appRoutes, type AppRoute, type RouteId } from "./routes.js";
import { createSingleFlight } from "./session-refresh.js";
import "./styles.css";
import "./design.css";
import {BrandingProvider, BrandingSettings} from "./Branding.js";
import {Navigation,QuickActions} from "./Navigation.js";
import {ContextSwitcher,HierarchyPage} from './Hierarchy.js';

interface User {
  id: string; email: string; name: string; tenantId: string; tenantName: string;
  contextId: string; contextName: string; role: string; capabilities: string[];contextKind?:string;canProvision?:boolean;parentContextId?:string|null;initialPasswordRequired?:boolean;
}
interface Session { accessToken: string; expiresIn: number; user: User; }
interface ApiError { error?: { message?: string; correlationId?: string } }

async function request<T>(path: string, init: RequestInit = {}, accessToken?: string): Promise<T> {
  const requestHeaders = new Headers(init.headers);
  if (init.body) requestHeaders.set("content-type", "application/json");
  if (accessToken) requestHeaders.set("authorization", `Bearer ${accessToken}`);
  const response = await fetch(`/api${path}`, {
    ...init,
    credentials: "include",
    headers: requestHeaders,
  });
  const body = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as ApiError).error?.message || "Não foi possível concluir a operação");
  return body as T;
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [routeId, setRouteId] = useState<RouteId>("overview");
  const [notice, setNotice] = useState<string | null>(null);
  const [modules,setModules]=useState<{scope:string;items:string[]}|null>(null);
  const [menuError,setMenuError]=useState(false);
  const [switching,setSwitching]=useState(false);const [contextRevision,setContextRevision]=useState(0);
  const [selectedCondoId,setSelectedCondoId]=useState(()=>localStorage.getItem("noduos.condominium")||"");

  const sessionRevision = useRef(0);
  const loggingOut = useRef(false);
  const refresh = useMemo(() => createSingleFlight(async () => {
    if (loggingOut.current) return null;
    const revision = sessionRevision.current;
    try {
      const next = await request<Session>("/v1/auth/refresh", { method: "POST", headers: { "x-noduos-csrf": "1" } });
      if (revision === sessionRevision.current) setSession(next);
      return next;
    } catch {
      if (revision === sessionRevision.current) setSession(null);
      return null;
    } finally { if (revision === sessionRevision.current) setBooting(false); }
  }), []);

  useEffect(() => { void refresh.run(); }, [refresh]);
  useEffect(()=>{setSelectedCondoId('');localStorage.removeItem('noduos.condominium');},[session?.user.contextId]);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(() => { if (!loggingOut.current) void refresh.run(); }, Math.max(5000, (session.expiresIn - 60) * 1000));
    return () => clearTimeout(timer);
  }, [session, refresh]);
  useEffect(()=>{if(!session){setModules(null);setMenuError(false);return;}const controller=new AbortController();const scope=`${session.user.tenantId}:${session.user.contextId}`;void fetch('/api/v1/ui/modules',{headers:{authorization:`Bearer ${session.accessToken}`},signal:controller.signal}).then(async response=>{if(!response.ok)throw new Error('modules');const data=await response.json();if(!Array.isArray(data.items))throw new Error('modules');setModules({scope,items:data.items});setMenuError(false);}).catch(()=>{if(!controller.signal.aborted){setModules(null);setMenuError(true);}});return()=>controller.abort();},[session]);
  const allowedRoutes = useMemo(() => appRoutes.filter((route) => session?.user.capabilities.includes(route.capability)&&(!['master','partner'].includes(session.user.contextKind||'')||['overview','hierarchy','settings'].includes(route.id))&&(route.id!=='hierarchy'||session.user.canProvision)&&(route.core||(modules?.scope===`${session?.user.tenantId}:${session?.user.contextId}`&&modules.items.includes(route.moduleId)))), [session,modules]);
  const route: AppRoute =
    allowedRoutes.find((item) => item.id === routeId) ??
    allowedRoutes[0] ??
    appRoutes[0]!;
  useEffect(()=>{window.scrollTo(0,0);},[route.id]);

  if (booting) return <main className="center-screen"><div className="spinner"/><p>Conectando ao NodeOS…</p></main>;
  if (!session) return <Login onAuthenticated={(next) => { sessionRevision.current++; loggingOut.current = false; setSession(next); setRouteId("overview"); }} />;
  if (session.user.initialPasswordRequired) return <InitialPassword session={session} onCompleted={user=>setSession({...session,user})}/>;

  async function logout() {
    if (loggingOut.current) return;
    loggingOut.current = true;
    sessionRevision.current++;
    // Wait for any rotation already in flight, then revoke its resulting token.
    const pending = refresh.pending();
    const latest = pending ? await pending : session;
    try { await request("/v1/auth/logout", { method: "POST", headers: { "x-noduos-csrf": "1" } }, latest?.accessToken || session!.accessToken); }
    finally { setSession(null); setBooting(false); }
  }
  async function switchContext(contextId:string){
    if(loggingOut.current||switching)return;loggingOut.current=true;setSwitching(true);sessionRevision.current++;
    try{const latest=refresh.pending()?await refresh.pending():session;const next=await request<Session>('/v1/auth/context',{method:'POST',headers:{'x-noduos-csrf':'1'},body:JSON.stringify({contextId})},latest?.accessToken||session!.accessToken);setSelectedCondoId('');localStorage.removeItem('noduos.condominium');setModules(null);setNotice(null);setRouteId('overview');setSession(next);}catch(reason){setNotice(reason instanceof Error?reason.message:'Não foi possível trocar o contexto');loggingOut.current=false;await refresh.run();}finally{loggingOut.current=false;setSwitching(false);}
  }

  return <BrandingProvider key={`${session.user.tenantId}:${session.user.contextId}`} token={session.accessToken} contextName={session.user.contextName}><div className="app-shell">
    <a className="skip-link" href="#main-content">Ir para o conteúdo</a>
    <Navigation routes={allowedRoutes} active={route.id} onNavigate={setRouteId} contextName={session.user.contextName} role={session.user.role}/>
    <main className="workspace" id="main-content" tabIndex={-1}>
      <div className="workspace-topbar"><span>Seu ambiente / <strong>{route.label}</strong></span><div className="user-menu"><span className="user-avatar" aria-hidden="true">{session.user.name.slice(0,2).toUpperCase()}</span><span>{session.user.name}</span><button onClick={() => void logout()}>Sair</button></div></div>
      <ContextSwitcher token={session.accessToken} current={session.user.contextId} busy={switching} onSwitch={id=>void switchContext(id)} revision={contextRevision}/>
      <header><div><p className="eyebrow">{route.core?'Plataforma':'Módulo do ambiente'}</p><h1>{route.label}</h1><p>{route.description}</p></div><span className="neutral-badge">{session.user.contextName}</span></header>
      {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice(null)}>×</button></div>}
      {menuError&&<div className="error" role="alert">Não foi possível verificar os módulos contratados. Recarregue a página para tentar novamente.</div>}
      {switching?<State title="Trocando ambiente" detail="Atualizando sessão, permissões e identidade…" loading/>:route.id==='hierarchy'?<HierarchyPage key={session.user.contextId} token={session.accessToken} onSwitch={id=>void switchContext(id)} onCreated={()=>setContextRevision(value=>value+1)}/>:<Page key={`${session.user.tenantId}:${session.user.contextId}:${route.id}`} route={route} session={session} notify={setNotice} selectedCondoId={selectedCondoId} selectCondo={(id)=>{setSelectedCondoId(id);localStorage.setItem("noduos.condominium",id);}} navigate={setRouteId}/>}
      {route.id==='overview'&&<QuickActions routes={allowedRoutes} onNavigate={setRouteId}/>}
    </main>
  </div></BrandingProvider>;
}

function Login({ onAuthenticated }: { onAuthenticated: (session: Session) => void }) {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(null);
    try { onAuthenticated(await request<Session>("/v1/auth/login", { method: "POST", body: JSON.stringify({ email, password }) })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Falha no login"); }
    finally { setBusy(false); }
  }
return <main className="login-shell"><form className="login-card" onSubmit={(event) => void submit(event)}><Brand/><p className="eyebrow">Conexão que impulsiona</p><h1>Acesse seu espaço</h1><p>Operação simples, conectada e segura.</p>{error && <div className="error" role="alert">{error}</div>}<label>E-mail<input required type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}/></label><label>Senha<input required minLength={8} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}/></label><button className="primary" disabled={busy}>{busy ? "Validando…" : "Entrar"}</button><small>Sessão protegida, escopo por contexto e auditoria ativa.</small></form></main>;
}

function InitialPassword({session,onCompleted}:{session:Session;onCompleted:(user:User)=>void}){
  const [password,setPassword]=useState('');const [confirmation,setConfirmation]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  async function submit(event:FormEvent){event.preventDefault();setBusy(true);setError('');try{const result=await request<{user:User}>('/v1/auth/initial-password',{method:'POST',headers:{'x-noduos-csrf':'1'},body:JSON.stringify({password,confirmation})},session.accessToken);onCompleted(result.user);}catch(reason){setError(reason instanceof Error?reason.message:'Não foi possível definir a senha.');}finally{setBusy(false);}}
  return <main className="login-shell"><form className="login-card" onSubmit={event=>void submit(event)}><Brand/><p className="eyebrow">Primeiro acesso</p><h1>Defina sua senha pessoal</h1><p>Você entrou com uma senha temporária. Crie agora uma senha exclusiva para sua conta.</p>{error&&<div className="error" role="alert">{error}</div>}<label>Nova senha<input required minLength={12} maxLength={128} autoComplete="new-password" type="password" value={password} onChange={event=>setPassword(event.target.value)}/></label><label>Confirme a nova senha<input required minLength={12} maxLength={128} autoComplete="new-password" type="password" value={confirmation} onChange={event=>setConfirmation(event.target.value)}/></label><button className="primary" disabled={busy}>{busy?'Salvando…':'Concluir acesso'}</button><small>A senha temporária deixa de funcionar assim que esta etapa for concluída.</small></form></main>;
}

function Brand() { return <div className="brand" aria-label="NodeOS"><span>Node</span><i>O</i><b>S</b></div>; }

function Page({ route, session, notify, selectedCondoId, selectCondo, navigate }: { route: AppRoute; session: Session; notify: (message: string) => void; selectedCondoId:string; selectCondo:(id:string)=>void; navigate:(id:RouteId)=>void }) {
  switch (route.id) {
    case "overview": return <Overview session={session} navigate={navigate}/>;
    case "spaces": return <EntityPage title="Espaços" endpoint="spaces" session={session} fields={[{ key: "name", label: "Nome do espaço" }]} columns={["name","status"]} canWrite={session.user.capabilities.includes("spaces.write")} notify={notify}/>;
    case "people": return <EntityPage title="Pessoas" endpoint="people" session={session} fields={[{ key: "name", label: "Nome" },{ key: "email", label: "E-mail", type: "email", optional: true }]} columns={["name","email","status"]} canWrite={session.user.capabilities.includes("people.write")} notify={notify}/>;
    case "condominiums": return <CondominiumsPage session={session} notify={notify} selectedCondoId={selectedCondoId} selectCondo={selectCondo} openNetwork={()=>navigate("network")}/>;
    case "network": return <NetworkWizard session={session} notify={notify} selectedCondoId={selectedCondoId} selectCondo={selectCondo}/>;
    case "devices": return <EntityPage title={route.label} endpoint={`modules/${route.moduleId}/${route.resource}`} session={session} fields={route.fields || []} columns={route.columns || ["name","status"]} canWrite={session.user.capabilities.includes(`${route.moduleId}.write`)} notify={notify}/>;
    case "settings": return <BrandingSettings token={session.accessToken} canWrite={session.user.capabilities.includes("settings.write")} notify={notify}/>;
    default: return <EntityPage title={route.label} endpoint={`modules/${route.moduleId}/${route.resource}`} session={session} fields={route.fields || []} columns={route.columns || ["name","status"]} canWrite={session.user.capabilities.includes(`${route.moduleId}.write`)} notify={notify}/>;
  }
}

interface Condominium { id:string;name:string;document?:string;address?:string;city?:string;state?:string;status:string;device_count?:number;tunnel_id?:string;tunnel_status?:string;remote_subnet?:string;router_ip?:string }
interface DiscoveryCandidate { ipAddress:string;openPorts:number[];vendor:string;discoveryKind:string;recommendedName:string;recommendedDeviceType:string;recommendedIntegrationProtocol?:string;recommendedApiScheme?:string;recommendedApiPort?:number;confidence:string }
interface CondoDevice { id:string;name:string;kind:string;status:string;ip_address:string;vendor?:string;integration_protocol?:string }
function CondominiumsPage({session,notify,selectedCondoId,selectCondo,openNetwork}:{session:Session;notify:(message:string)=>void;selectedCondoId:string;selectCondo:(id:string)=>void;openNetwork:()=>void}) {
  const importKey=useRef(crypto.randomUUID());
  const [items,setItems]=useState<Condominium[]>([]);const [busy,setBusy]=useState("");const [error,setError]=useState<string|null>(null);const [candidates,setCandidates]=useState<DiscoveryCandidate[]>([]);const [candidate,setCandidate]=useState<DiscoveryCandidate|null>(null);const [devices,setDevices]=useState<CondoDevice[]>([]);const [form,setForm]=useState({name:"",document:"",address:"",city:"",state:""});const [deviceForm,setDeviceForm]=useState({name:"",kind:"",vendor:"",integrationProtocol:"",apiScheme:"http",apiPort:"80",username:"",password:""});
  const selected=items.find((item)=>item.id===selectedCondoId)||null;
  const load=useCallback(async()=>{try{const data=await request<{items:Condominium[]}>("/v1/condominiums",{},session.accessToken);setItems(data.items);const active=data.items.find((item)=>item.id===selectedCondoId)||data.items[0];if(active&&!selectedCondoId)selectCondo(active.id);if(active){const deviceData=await request<{items:CondoDevice[]}>(`/v1/condominiums/${active.id}/devices`,{},session.accessToken);setDevices(deviceData.items);}setError(null);}catch(reason){setError(reason instanceof Error?reason.message:"Falha ao carregar condomínios");}},[session.accessToken,selectedCondoId,selectCondo]);
  useEffect(()=>{void load();},[load]);
  async function create(event:FormEvent){event.preventDefault();setBusy("create");try{const created=await request<Condominium>("/v1/condominiums",{method:"POST",headers:{"idempotency-key":`condominium-${crypto.randomUUID()}`},body:JSON.stringify(form)},session.accessToken);selectCondo(created.id);setForm({name:"",document:"",address:"",city:"",state:""});notify("Condomínio criado. Agora configure a MikroTik.");await load();}catch(reason){setError(reason instanceof Error?reason.message:"Falha ao criar condomínio");}finally{setBusy("");}}
  async function discover(){if(!selected)return;setBusy("scan");setCandidates([]);try{const result=await request<{items:DiscoveryCandidate[];count:number}>(`/v1/condominiums/${selected.id}/discover`,{method:"POST"},session.accessToken);setCandidates(result.items);notify(`${result.count} dispositivo(s) encontrado(s).`);setError(null);}catch(reason){setError(reason instanceof Error?reason.message:"Falha na varredura");}finally{setBusy("");}}
  function choose(item:DiscoveryCandidate){importKey.current=crypto.randomUUID();setCandidate(item);setDeviceForm({name:item.recommendedName,kind:item.recommendedDeviceType,vendor:item.vendor,integrationProtocol:item.recommendedIntegrationProtocol||"",apiScheme:item.recommendedApiScheme||"http",apiPort:String(item.recommendedApiPort||80),username:"",password:""});}
  async function importDevice(event:FormEvent){event.preventDefault();if(!selected||!candidate)return;setBusy("import");try{await request(`/v1/condominiums/${selected.id}/devices`,{method:"POST",headers:{"idempotency-key":`device-import-${importKey.current}`},body:JSON.stringify({...deviceForm,ipAddress:candidate.ipAddress,apiPort:Number(deviceForm.apiPort)})},session.accessToken);notify("Dispositivo adicionado ao condomínio.");setDeviceForm(current=>({...current,username:"",password:""}));setCandidate(null);setCandidates((current)=>current.filter((item)=>item.ipAddress!==candidate.ipAddress));await load();}catch(reason){setError(reason instanceof Error?reason.message:"Falha ao adicionar dispositivo");}finally{setBusy("");}}
  return <div className="condo-page">{error&&<div className="error" role="alert">{error}</div>}<div className="content-grid">{!session.user.parentContextId&&<form className="panel form-panel" onSubmit={(event)=>void create(event)}><p className="eyebrow">Novo cliente</p><h2>Criar condomínio</h2><label>Nome<input required value={form.name} onChange={(e)=>setForm({...form,name:e.target.value})}/></label><label>CNPJ/Documento<input value={form.document} onChange={(e)=>setForm({...form,document:e.target.value})}/></label><label>Endereço<input value={form.address} onChange={(e)=>setForm({...form,address:e.target.value})}/></label><div className="inline-fields"><label>Cidade<input value={form.city} onChange={(e)=>setForm({...form,city:e.target.value})}/></label><label>UF<input maxLength={2} value={form.state} onChange={(e)=>setForm({...form,state:e.target.value.toUpperCase()})}/></label></div><button className="primary" disabled={busy==="create"}>{busy==="create"?"Criando…":"Criar condomínio"}</button></form>}<section className="panel table-panel"><div className="panel-heading"><div><p className="eyebrow">Carteira</p><h2>Ambiente e implantação</h2></div><button className="secondary" onClick={()=>void load()}>Atualizar</button></div>{items.length===0?<State title="Nenhum condomínio" detail="Cadastre o primeiro cliente para iniciar a implantação."/>:<div className="condo-list">{items.map((item)=><button key={item.id} className={selectedCondoId===item.id?"selected":""} onClick={()=>selectCondo(item.id)}><span><strong>{item.name}</strong><small>{[item.city,item.state].filter(Boolean).join(" / ")||"Local não informado"}</small></span><span className={`setup-pill ${item.tunnel_status||"pending"}`}>{item.tunnel_status||"sem MikroTik"}</span></button>)}</div>}</section></div>
  {selected&&<><section className="panel condo-detail"><div className="panel-heading"><div><p className="eyebrow">Implantação</p><h2>{selected.name}</h2><p>{selected.address||"Endereço ainda não informado"}</p></div><span className="network-badge ready">{selected.device_count||0} dispositivo(s)</span></div><div className="setup-steps"><article className="done"><b>1</b><span><strong>Condomínio cadastrado</strong><small>Base comercial pronta</small></span></article><article className={selected.tunnel_id?"done":""}><b>2</b><span><strong>MikroTik e WireGuard</strong><small>{selected.tunnel_id?`${selected.remote_subnet} · ${selected.tunnel_status}`:"Aguardando configuração"}</small></span></article><article className={devices.length?"done":""}><b>3</b><span><strong>Inventário de dispositivos</strong><small>{devices.length?`${devices.length} importado(s)`:"Aguardando varredura"}</small></span></article></div><div className="action-row"><button className="primary" onClick={openNetwork}>{selected.tunnel_id?"Abrir configuração da MikroTik":"Adicionar MikroTik"}</button><button className="secondary" disabled={!selected.tunnel_id||busy==="scan"} onClick={()=>void discover()}>{busy==="scan"?"Varrendo a rede…":"Buscar dispositivos"}</button></div></section>
  {candidates.length>0&&<section className="panel"><p className="eyebrow">Descoberta de rede</p><h2>Dispositivos encontrados</h2><div className="candidate-grid">{candidates.map((item)=><button key={item.ipAddress} className={candidate?.ipAddress===item.ipAddress?"selected":""} onClick={()=>choose(item)}><strong>{item.recommendedName}</strong><span>{item.ipAddress}</span><small>{item.vendor} · portas {item.openPorts.join(", ")} · confiança {item.confidence}</small></button>)}</div></section>}
  {candidate&&<form className="panel device-import" onSubmit={(event)=>void importDevice(event)}><p className="eyebrow">Confirmar perfil</p><h2>Adicionar {candidate.ipAddress}</h2><div className="form-grid"><label>Nome<input required value={deviceForm.name} onChange={(e)=>setDeviceForm({...deviceForm,name:e.target.value})}/></label><label>Perfil<select value={deviceForm.kind} onChange={(e)=>setDeviceForm({...deviceForm,kind:e.target.value})}><option value="facial">Reconhecimento facial</option><option value="camera">Câmera</option><option value="nvr">NVR/DVR</option><option value="access-control">Controle de acesso</option><option value="network">Dispositivo de rede</option></select></label><label>Fabricante<input value={deviceForm.vendor} onChange={(e)=>setDeviceForm({...deviceForm,vendor:e.target.value})}/></label><label>Integração<input value={deviceForm.integrationProtocol} onChange={(e)=>setDeviceForm({...deviceForm,integrationProtocol:e.target.value})}/></label><label>Usuário<input autoComplete="off" value={deviceForm.username} onChange={(e)=>setDeviceForm({...deviceForm,username:e.target.value})}/></label><label>Senha<input type="password" autoComplete="new-password" value={deviceForm.password} onChange={(e)=>setDeviceForm({...deviceForm,password:e.target.value})}/></label><label>Esquema<select value={deviceForm.apiScheme} onChange={(e)=>setDeviceForm({...deviceForm,apiScheme:e.target.value})}><option value="http">HTTP</option><option value="https">HTTPS</option><option value="rtsp">RTSP</option></select></label><label>Porta<input type="number" min="1" max="65535" value={deviceForm.apiPort} onChange={(e)=>setDeviceForm({...deviceForm,apiPort:e.target.value})}/></label></div><div className="action-row"><button className="primary" disabled={busy==="import"}>{busy==="import"?"Adicionando…":"Adicionar ao condomínio"}</button><button type="button" className="secondary" onClick={()=>setCandidate(null)}>Cancelar</button></div><small>A senha é criptografada no cofre do servidor; o banco guarda apenas uma referência.</small></form>}
  {devices.length>0&&<section className="panel table-panel"><div className="panel-heading"><h2>Dispositivos do condomínio</h2></div><div className="table-wrap"><table><thead><tr><th>Nome</th><th>IP</th><th>Perfil</th><th>Fabricante</th><th>Status</th></tr></thead><tbody>{devices.map((item)=><tr key={item.id}><td>{item.name}</td><td>{item.ip_address}</td><td>{item.kind}</td><td>{item.vendor||"—"}</td><td>{item.status}</td></tr>)}</tbody></table></div></section>}</>}</div>;
}

interface NetworkProfile { endpointHost:string;endpointPort:number;serverAddress:string;serverPublicKey:string;interfaceName:string;ready:boolean }
interface NetworkRuntime { connected:boolean;peerFound:boolean;handshakeAgeSeconds:number|null;rxBytes:number;txBytes:number }
interface NetworkTunnel { id:string;condominium_id:string;condominium_name?:string;name:string;interface_name:string;client_tunnel_address:string;remote_subnet:string;router_ip:string;peer_public_key?:string;status:string;mikrotikScript?:string;publicKeyCommand?:string;last_handshake_at?:string;runtime?:NetworkRuntime }
function NetworkWizard({session,notify,selectedCondoId,selectCondo}:{session:Session;notify:(message:string)=>void;selectedCondoId:string;selectCondo:(id:string)=>void}) {
  const [networkConfirmed,setNetworkConfirmed]=useState(false);
  const [profile,setProfile]=useState<NetworkProfile|null>(null);const [condos,setCondos]=useState<Condominium[]>([]);const [items,setItems]=useState<NetworkTunnel[]>([]);const [selected,setSelected]=useState<NetworkTunnel|null>(null);const [publicKey,setPublicKey]=useState("");const [busy,setBusy]=useState(false);const [error,setError]=useState<string|null>(null);const [form,setForm]=useState({name:"MikroTik principal",remoteSubnet:"",routerIp:"",interfaceName:"wg-nodeos"});
  const load=useCallback(async()=>{try{const [p,c,t]=await Promise.all([request<NetworkProfile>("/v1/network/profile",{},session.accessToken),request<{items:Condominium[]}>("/v1/condominiums",{},session.accessToken),request<{items:NetworkTunnel[]}>(`/v1/network/tunnels${selectedCondoId?`?condominiumId=${selectedCondoId}`:""}`,{},session.accessToken)]);setProfile(p);setCondos(c.items);setItems(t.items);setSelected((current)=>current?t.items.find((item)=>item.id===current.id)||t.items[0]||null:t.items[0]||null);setError(null);}catch(reason){setError(reason instanceof Error?reason.message:"Falha ao carregar rede");}},[session.accessToken,selectedCondoId]);
  useEffect(()=>{void load();},[load]);
  async function create(event:FormEvent){event.preventDefault();if(!selectedCondoId||!networkConfirmed)return;setBusy(true);try{const tunnel=await request<NetworkTunnel>("/v1/network/tunnels",{method:"POST",headers:{"idempotency-key":`network-${crypto.randomUUID()}`},body:JSON.stringify({...form,condominiumId:selectedCondoId})},session.accessToken);setSelected(tunnel);setItems([tunnel]);notify("Configuração preparada. Execute o script na MikroTik.");setError(null);}catch(reason){setError(reason instanceof Error?reason.message:"Falha ao preparar túnel");}finally{setBusy(false);}}
  async function activate(){if(!selected)return;setBusy(true);try{const result=await request<{status:string;runtime:NetworkRuntime}>(`/v1/network/tunnels/${selected.id}/activate`,{method:"POST",body:JSON.stringify({publicKey})},session.accessToken);setSelected({...selected,status:result.status,peer_public_key:publicKey,runtime:result.runtime});notify("Peer sincronizado. Aguarde o primeiro handshake.");setError(null);}catch(reason){setError(reason instanceof Error?reason.message:"Falha ao ativar peer");}finally{setBusy(false);}}
  async function status(){if(!selected)return;setBusy(true);try{const result=await request<NetworkTunnel>(`/v1/network/tunnels/${selected.id}/status`,{},session.accessToken);setSelected({...selected,...result});setError(null);}catch(reason){setError(reason instanceof Error?reason.message:"Falha ao consultar status");}finally{setBusy(false);}}
  return <div className="network-wizard">{error&&<div className="error" role="alert">{error}</div>}<section className="panel condo-selector"><p className="eyebrow">Contexto obrigatório</p><h2>Escolha o condomínio</h2><select value={selectedCondoId} onChange={(e)=>{selectCondo(e.target.value);setSelected(null);}}><option value="">Selecione um condomínio</option>{condos.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select>{condos.length===0&&<p>Crie primeiro o condomínio na página Condomínios.</p>}</section><section className="panel network-profile"><div><p className="eyebrow">Perfil global</p><h2>Servidor WireGuard</h2></div><div className={`network-badge ${profile?.ready?"ready":""}`}>{profile?.ready?"Pronto":"Incompleto"}</div><dl><div><dt>Endpoint</dt><dd>{profile?`${profile.endpointHost}:${profile.endpointPort}`:"—"}</dd></div><div><dt>Endereço</dt><dd>{profile?.serverAddress||"—"}</dd></div><div><dt>Chave pública</dt><dd className="mono">{profile?.serverPublicKey||"—"}</dd></div></dl></section>
  {selectedCondoId&&items.length===0&&<form className="panel form-panel network-create" onSubmit={(event)=>void create(event)}><p className="eyebrow">Etapa 1</p><h2>Dados da rede da MikroTik</h2><div className="form-grid"><label>Nome da instalação<input required value={form.name} onChange={(e)=>setForm({...form,name:e.target.value})}/></label><label>Rede interna dos equipamentos (CIDR)<input required placeholder="Ex.: 192.168.20.0/24" value={form.remoteSubnet} onChange={(e)=>{setNetworkConfirmed(false);setForm({...form,remoteSubnet:e.target.value});}}/></label><label>IP da MikroTik nessa rede<input required placeholder="Ex.: 192.168.20.1" value={form.routerIp} onChange={(e)=>{setNetworkConfirmed(false);setForm({...form,routerIp:e.target.value});}}/></label><label>Interface WireGuard<input required value={form.interfaceName} onChange={(e)=>setForm({...form,interfaceName:e.target.value})}/></label></div><p>Informe a rede real onde estão os equipamentos. Consulte IP → Addresses na MikroTik; não utilize uma rede padrão por suposição. Redes de telefonia/SIP ou visitantes devem permanecer fora, salvo autorização específica.</p><label style={{display:"flex",alignItems:"center",gap:10}}><input style={{width:18}} type="checkbox" checked={networkConfirmed} onChange={(e)=>setNetworkConfirmed(e.target.checked)}/>Confirmo que a rede {form.remoteSubnet||"(não informada)"} e o roteador {form.routerIp||"(não informado)"} pertencem aos equipamentos deste cliente.</label><button className="primary" disabled={busy||!profile?.ready||!networkConfirmed||!form.remoteSubnet||!form.routerIp}>{busy?"Preparando…":"Gerar configuração da MikroTik"}</button></form>}
  {items.length>0&&<section className="panel table-panel"><div className="panel-heading"><div><p className="eyebrow">Instalação selecionada</p><h2>{items[0]?.condominium_name||condos.find((item)=>item.id===selectedCondoId)?.name}</h2></div><button className="secondary" onClick={()=>void load()}>Atualizar</button></div><div className="tunnel-list">{items.map((item)=><button key={item.id} className={selected?.id===item.id?"selected":""} onClick={()=>{setSelected(item);setPublicKey(item.peer_public_key||"");}}><strong>{item.name}</strong><span>{item.remote_subnet}</span><small>{item.status}</small></button>)}</div></section>}
  {selected&&<section className="panel tunnel-setup"><p className="eyebrow">Etapas 2, 3 e 4</p><h2>Executar na MikroTik</h2><ol className="instruction-list"><li>Abra New Terminal no WinBox.</li><li>Copie e execute o bloco completo abaixo.</li><li>Execute o comando de leitura e copie somente o valor de <strong>public-key</strong>.</li><li>Cole a chave no campo e sincronize o servidor.</li></ol><pre className="script-box">{selected.mikrotikScript}</pre><button className="secondary" onClick={()=>void navigator.clipboard.writeText(selected.mikrotikScript||"")}>Copiar script completo</button><h3>Comando para ler a chave pública</h3><pre className="script-box compact">{selected.publicKeyCommand}</pre><button className="secondary" onClick={()=>void navigator.clipboard.writeText(selected.publicKeyCommand||"")}>Copiar comando da chave</button><label>Chave pública da MikroTik<input className="mono" value={publicKey} onChange={(e)=>setPublicKey(e.target.value.trim())} placeholder="Cole somente a public-key"/></label><div className="action-row"><button className="primary" disabled={busy||publicKey.length<44} onClick={()=>void activate()}>Ativar túnel</button><button className="secondary" disabled={busy||!selected.peer_public_key} onClick={()=>void status()}>Testar conexão</button></div>{selected.runtime&&<div className={`runtime-card ${selected.runtime.connected?"connected":""}`}><strong>{selected.runtime.connected?"Túnel conectado":"Aguardando handshake"}</strong><span>Peer: {selected.runtime.peerFound?"configurado":"não encontrado"}</span><span>Último handshake: {selected.runtime.handshakeAgeSeconds==null?"ainda não ocorreu":`${selected.runtime.handshakeAgeSeconds}s atrás`}</span><span>RX {selected.runtime.rxBytes} B · TX {selected.runtime.txBytes} B</span></div>}</section>}</div>;
}

function Overview({ session,navigate }: { session: Session;navigate:(id:RouteId)=>void }) {
  const [data, setData] = useState<Record<string, number> | null>(null); const [error, setError] = useState<string | null>(null);
  useEffect(() => { request<Record<string, number>>("/v1/overview", {}, session.accessToken).then(setData).catch((reason) => setError(reason.message)); }, [session.accessToken]);
  if (error) return <State title="Não foi possível carregar" detail={error}/>;
  if (!data) return <State title="Carregando visão geral" detail="Consultando dados do contexto ativo…" loading/>;
  const kind=session.user.contextKind||'organization';
  const isMaster=kind==='master',isPartner=kind==='partner';
  const title=isMaster?'Visão da operação comercial':isPartner?'Painel do parceiro':'Painel de gestão do espaço';
  const intro=isMaster?'Acompanhe sua carteira e padronize a criação de parceiros.':isPartner?'Organize os espaços do parceiro e acompanhe as implantações.':'Acompanhe pessoas, acessos, equipamentos e as próximas ações do seu espaço.';
  const actions:[RouteId,string,string][]=isMaster?[['hierarchy','Criar parceiro','Abra um parceiro com identidade e uma conta gestora.'],['settings','Ajustar marca','Defina a identidade da operação Master.']]:isPartner?[['hierarchy','Criar espaço','Cadastre condomínio, coworking, escola ou empresa.'],['settings','Ajustar marca','Defina a identidade do parceiro.']]:[['people','Cadastrar pessoas','Crie moradores, membros, colaboradores ou locatários.'],['access-control','Controle de acesso','Acompanhe credenciais e permissões de entrada.'],['cameras','Câmeras','Consulte os streams e a integridade do vídeo.'],['devices','Equipamentos','Veja faciais, controladoras e câmeras integradas.']];
  return <><section className="panel"><p className="eyebrow">{isMaster?'MASTER':isPartner?'PARCEIRO':'GESTÃO DO ESPAÇO'}</p><h2>{title}</h2><p>{intro}</p><div className="status-row"><span className="status-dot"/>Ambiente conectado e isolado por contexto</div></section><div className="metric-grid"><Metric title={isMaster?'Espaços da carteira':isPartner?'Espaços atendidos':'Espaços'} value={data.spaces ?? 0}/><Metric title="Pessoas" value={data.people ?? 0}/><Metric title="Dispositivos" value={data.devices ?? 0}/><Metric title="Online" value={data.devices_online ?? 0} tone="success"/></div><section className="panel quick-actions"><div className="panel-heading"><div><p className="eyebrow">Próximas ações</p><h2>{isMaster?'Expanda a rede':'Gestão rápida'}</h2></div></div><div className="shortcut-grid">{actions.map(([route,label,description])=><button key={route} onClick={()=>navigate(route)}><strong>{label}</strong><small>{description}</small><span className="shortcut-arrow" aria-hidden="true">↗</span></button>)}</div></section></>;
}

function Metric({ title, value, tone = "default" }: { title: string; value: number; tone?: string }) { return <article className={`metric ${tone}`}><span>{title}</span><strong>{value}</strong><small>contexto atual</small></article>; }

interface Field { key: string; label: string; type?: string; placeholder?: string; optional?: boolean }
type Item = Record<string, string | null>;
function EntityPage({ title, endpoint, session, fields, columns, canWrite, notify }: { title: string; endpoint: string; session: Session; fields: Field[]; columns: string[]; canWrite: boolean; notify: (message: string) => void }) {
  const [items, setItems] = useState<Item[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null); const [form, setForm] = useState<Record<string,string>>({}); const [saving, setSaving] = useState(false);
  const load = useCallback(async () => { setLoading(true); try { const data = await request<{items: Item[]}>(`/v1/${endpoint}`, {}, session.accessToken); setItems(data.items); setError(null); } catch (reason) { setError(reason instanceof Error ? reason.message : "Falha ao carregar"); } finally { setLoading(false); } }, [endpoint, session.accessToken]);
  useEffect(() => { void load(); }, [load]);
  async function submit(event: FormEvent) { event.preventDefault(); setSaving(true); try { await request(`/v1/${endpoint}`, { method: "POST", headers: { "idempotency-key": `${endpoint}-${crypto.randomUUID()}` }, body: JSON.stringify(form) }, session.accessToken); setForm({}); notify(`${title}: registro criado com sucesso.`); await load(); } catch (reason) { setError(reason instanceof Error ? reason.message : "Falha ao salvar"); } finally { setSaving(false); } }
  return <div className="content-grid">{canWrite && <form className="panel form-panel" onSubmit={(event) => void submit(event)}><h2>Novo registro</h2>{fields.map((field) => <label key={field.key}>{field.label}<input required={!field.optional} type={field.type || "text"} placeholder={field.placeholder} value={form[field.key] || ""} onChange={(e) => setForm({...form,[field.key]:e.target.value})}/></label>)}<button className="primary" disabled={saving}>{saving ? "Salvando…" : "Criar"}</button></form>}<section className="panel table-panel"><div className="panel-heading"><h2>{title}</h2><button className="secondary" onClick={() => void load()}>Atualizar</button></div>{error ? <State title="Falha na consulta" detail={error}/> : loading ? <State title="Carregando" detail="Buscando registros…" loading/> : items.length === 0 ? <State title="Nenhum registro" detail="Crie o primeiro registro para iniciar este fluxo."/> : <div className="table-wrap"><table><thead><tr>{columns.map((column) => <th key={column}>{labels[column] || column}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={String(item.id)}>{columns.map((column) => <td key={column}>{item[column] || "—"}</td>)}</tr>)}</tbody></table></div>}</section></div>;
}

const labels: Record<string,string> = { name:"Nome",email:"E-mail",status:"Status",kind:"Tipo",unit:"Unidade",contact:"Contato",document:"Documento",destination:"Destino",holder:"Portador",space:"Área",scheduled_at:"Data e hora",carrier:"Transportadora",category:"Categoria",priority:"Prioridade",location:"Local",audience:"Público",created_at:"Criado em",amount:"Valor",due_date:"Vencimento",provider:"Provedor",channel:"Canal",service:"Serviço" };

function Settings({ session, notify }: { session: Session; notify: (message: string) => void }) {
  const [organizationName, setOrganizationName] = useState(""); const [primaryColor, setPrimaryColor] = useState("#00A37A"); const [busy, setBusy] = useState(true); const canWrite = session.user.capabilities.includes("settings.write");
  useEffect(() => { request<{organization_name:string;primary_color:string}>("/v1/settings", {}, session.accessToken).then((data) => { setOrganizationName(data.organization_name); setPrimaryColor(data.primary_color); }).finally(() => setBusy(false)); }, [session.accessToken]);
  async function submit(event: FormEvent) { event.preventDefault(); setBusy(true); try { await request("/v1/settings", { method: "PUT", body: JSON.stringify({ organizationName, primaryColor }) }, session.accessToken); document.documentElement.style.setProperty("--green", primaryColor); notify("Configurações atualizadas."); } finally { setBusy(false); } }
  return <form className="panel settings" onSubmit={(event) => void submit(event)}><h2>Identidade da organização</h2><label>Nome<input disabled={!canWrite} value={organizationName} onChange={(e) => setOrganizationName(e.target.value)}/></label><label>Cor primária<input disabled={!canWrite} type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)}/></label>{canWrite && <button className="primary" disabled={busy}>{busy ? "Salvando…" : "Salvar alterações"}</button>}</form>;
}

function State({ title, detail, loading = false }: { title: string; detail: string; loading?: boolean }) { return <div className="empty-state">{loading ? <div className="spinner"/> : <span className="empty-icon">◇</span>}<h3>{title}</h3><p>{detail}</p></div>; }

createRoot(document.getElementById("root")!).render(<StrictMode><App/></StrictMode>);
