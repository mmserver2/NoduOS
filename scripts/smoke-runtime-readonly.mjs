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
  const headers = {authorization:`Bearer ${access}`};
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
