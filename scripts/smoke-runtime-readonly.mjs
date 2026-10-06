import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const origin = "http://127.0.0.1:4100";
const credentials = await readFile("/opt/noduos/shared/secrets/pilot-admin-credentials.txt", "utf8");
const email = /^EMAIL=(.*)$/m.exec(credentials)?.[1].trim();
const password = /^PASSWORD=(.*)$/m.exec(credentials)?.[1].trim();
assert.ok(email && password, "Credencial de verificação ausente");
let access;
const call = (path, options = {}) => fetch(origin + path, {...options, signal: AbortSignal.timeout(7000)});
try {
  const health = await call("/health");
  assert.equal(health.status, 200, "Saúde indisponível");
  const anonymous = await call("/v1/spaces");
  assert.equal(anonymous.status, 401, "Consulta anônima não bloqueada");
  const login = await call("/v1/auth/login", {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email,password})});
  assert.equal(login.status,200,"Login de verificação falhou");
  access = (await login.json()).accessToken;
  assert.equal(typeof access,"string","Sessão não emitida");
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie,"Cookie de renovação ausente");
  const previousAccess = access;
  const rotations = await Promise.all([1,2].map(()=>call("/v1/auth/refresh",{method:"POST",headers:{cookie,"x-noduos-csrf":"1"}})));
  const winner = rotations.find(response=>response.status===200);
  if(winner) access = (await winner.json()).accessToken;
  assert.deepEqual(rotations.map(response=>response.status).sort(),[200,401],"Token de renovação deve ter um único consumidor");
  const stale = await call("/v1/auth/me",{headers:{authorization:`Bearer ${previousAccess}`}});
  assert.equal(stale.status,401,"Token anterior permaneceu ativo após rotação");
  const headers = {authorization:`Bearer ${access}`};
  const menuAnonymous=await call('/v1/ui/modules');
  assert.equal(menuAnonymous.status,401,'Menu não deve divulgar módulos sem autenticação');
  const menu=await call('/v1/ui/modules',{headers});
  assert.equal(menu.status,200,'Módulos do contexto indisponíveis');
  assert.ok(Array.isArray((await menu.json()).items),'Contrato de módulos inválido');
  const branding=await call('/v1/settings',{headers});
  assert.equal(branding.status,200,'Identidade indisponível');
  assert.match((await branding.json()).primary_color,/^#[0-9a-f]{6}$/i);
  const condominiums=await call("/v1/condominiums",{headers});
  assert.equal(condominiums.status,200,"Consulta de condomínios indisponível");
  const condominium=(await condominiums.json()).items[0];
  const profile=await call("/v1/network/profile",{headers});
  assert.equal(profile.status,200,"Perfil de rede indisponível");
  const tunnels=await call("/v1/network/tunnels",{headers});
  assert.equal(tunnels.status,200,"Consulta de túneis indisponível");
  if(condominium){
    const invalid=await call("/v1/network/tunnels",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({condominiumId:condominium.id,name:"Synthetic invalid request",remoteSubnet:"127.0.0.0/24",routerIp:"127.0.0.1"})});
    assert.equal(invalid.status,400);assert.equal((await invalid.json()).error?.code,"NETWORK_SCOPE_INVALID");
    const missingKey=await call(`/v1/condominiums/${condominium.id}/devices`,{method:"POST",headers:{...headers,"content-type":"application/json"},body:"{}"});
    assert.equal(missingKey.status,400);assert.equal((await missingKey.json()).error?.code,"IDEMPOTENCY_KEY_REQUIRED");
    console.log("PASS: consultas do wizard, rede proibida e importação sem chave; sem varredura/ativação");
  }else console.log("SKIP: negativas de wizard dependentes de condomínio existente");
  const foreign = await call("/v1/modules/condo.cameras/charges",{headers});
  assert.equal(foreign.status,404,"Recurso de outro módulo não foi bloqueado");
  const cameras = await call("/v1/modules/condo.cameras/cameras",{headers});
  assert.equal(cameras.status,200,"Recurso legítimo indisponível");
  console.log("PASS: renovação concorrente, invalidação do token anterior e limites de recursos dos módulos");
  const me = await call("/v1/auth/me",{headers});
  assert.equal(me.status,200,"Sessão não reconhecida");
  const spaces = await call("/v1/spaces",{headers});
  assert.equal(spaces.status,200,"Consulta autenticada falhou");
  const denied = await call("/v1/spaces",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({name:"Verificação sem gravação: chave ausente"})});
  assert.equal(denied.status,400,"Escrita sem chave não bloqueada");
  assert.equal((await denied.json()).error?.code,"IDEMPOTENCY_KEY_REQUIRED");
  console.log("PASS: saúde, login, consulta autenticada e negativa sem chave; nenhum cadastro criado");
} finally {
  if(access) {
    const logout=await call("/v1/auth/logout",{method:"POST",headers:{authorization:`Bearer ${access}`,"x-noduos-csrf":"1"}});
    assert.equal(logout.status,204,"Logout de verificação falhou");
    const revoked=await call("/v1/auth/me",{headers:{authorization:`Bearer ${access}`}});
    assert.equal(revoked.status,401,"Sessão não revogada");
    console.log("PASS: logout e revogação da sessão de verificação");
  }
}
