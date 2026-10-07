import http from "node:http";
import {hierarchyHandler,contextInfo,mapHierarchyError} from './hierarchy.mjs';
import net from "node:net";
import { networkInterfaces, uptime, totalmem, freemem, loadavg, cpus } from "node:os";
import { validateRemoteNetwork, validateDeviceAddress, readBoundedText } from "../../../modules/condo-network/runtime.mjs";
import { requireEnabledModules, deviceCredentialInput } from "./wizard-security.mjs";
import { importDevice } from "../../../modules/condo-devices/runtime.mjs";
import { deviceProfiles, deviceProfileById } from "./device-profiles.mjs";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink, readFile, readdir, stat, rm } from "node:fs/promises";
import path from "node:path";
import { execFile as execFileCallback, spawn } from "node:child_process";
import { promisify } from "node:util";
import { config } from "./config.mjs";
import { closePool, query, withTenant } from "./db.mjs";
import { hashPassword, safeIdempotencyKey, safeUuid, token, tokenHash, verifyPassword } from "./security.mjs";
import { executeIdempotent } from "./idempotency.mjs";
import { rotateSession } from "../../../modules/core-platform/runtime.mjs";
import { commercialModules, requireModuleResource, protectedModuleField, publicModuleRecord } from "./module-registry.mjs";

const startedAt = Date.now();
const metrics = { requests: 0, errors: 0, loginsOk: 0, loginsDenied: 0 };
const rateBuckets = new Map();
const streamPreviews = new Map();
const execFile = promisify(execFileCallback);
const moduleCapabilities = (write) => commercialModules.flatMap((moduleId) => write ? [`${moduleId}.read`,`${moduleId}.write`] : [`${moduleId}.read`]);
const roleCapabilities = Object.freeze({
  owner: new Set(["overview.read", "spaces.read", "spaces.write", "people.read", "people.write", "devices.read", "devices.write", "settings.read", "settings.write", "audit.read", ...moduleCapabilities(true)]),
  admin: new Set(["overview.read", "spaces.read", "spaces.write", "people.read", "people.write", "devices.read", "devices.write", "settings.read", "settings.write", "audit.read", ...moduleCapabilities(true)]),
  operator: new Set(["overview.read", "spaces.read", "people.read", "people.write", "devices.read", "devices.write", "settings.read", ...moduleCapabilities(false)]),
  viewer: new Set(["overview.read", "spaces.read", "people.read", "devices.read", "settings.read", ...moduleCapabilities(false)]),
});

function log(entry) {
  process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), service: "noduos-api", ...entry })}\n`);
}

function headers(correlationId, extra = {}) {
  return {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "x-correlation-id": correlationId,
    ...extra,
  };
}

function send(res, status, body, correlationId, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { ...headers(correlationId, extraHeaders), "content-length": Buffer.byteLength(payload) });
  res.end(payload);
}

function fail(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  throw error;
}

function text(value, field, max = 160, required = true) {
  if (value === undefined || value === null || value === "") {
    if (required) fail(400, "VALIDATION_ERROR", `${field} é obrigatório`);
    return null;
  }
  if (typeof value !== "string") fail(400, "VALIDATION_ERROR", `${field} inválido`);
  const normalized = value.trim();
  if (!normalized || normalized.length > max) fail(400, "VALIDATION_ERROR", `${field} inválido`);
  return normalized;
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > config.bodyLimitBytes) fail(413, "PAYLOAD_TOO_LARGE", "Payload excede o limite");
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error("shape");
    return parsed;
  } catch {
    fail(400, "INVALID_JSON", "JSON inválido");
  }
}

function cookies(req) {
  const output = {};
  for (const item of (req.headers.cookie || "").split(";")) {
    const position = item.indexOf("=");
    if (position > 0) output[item.slice(0, position).trim()] = decodeURIComponent(item.slice(position + 1).trim());
  }
  return output;
}

function refreshCookie(value, maxAge = config.refreshTtlSeconds) {
  const secure = config.cookieSecure ? "; Secure" : "";
  return `noduos_refresh=${encodeURIComponent(value)}; Path=/api/v1/auth; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

function clientIp(req) {
  return req.socket.remoteAddress || "unknown";
}

function rateLimit(key, maximum, windowMs) {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  bucket.count += 1;
  if (bucket.count > maximum) fail(429, "RATE_LIMITED", "Muitas tentativas; aguarde e tente novamente");
}

function sameOrigin(req) {
  const marker = req.headers["x-noduos-csrf"];
  if (marker !== "1") fail(403, "CSRF_REJECTED", "Requisição de sessão rejeitada");
}

function bearer(req) {
  const value = req.headers.authorization || "";
  const match = /^Bearer ([A-Za-z0-9_-]{40,})$/.exec(value);
  return match?.[1] || null;
}

function publicUser(row) {
  return { id: row.user_id, email: row.email, name: row.user_name, tenantId: row.tenant_id, tenantName: row.tenant_name, contextId: row.context_id, contextName: row.context_name, role: row.role, capabilities: [...(roleCapabilities[row.role] || new Set())] };
}
async function enrichedUser(row){const base=publicUser(row);const info=await contextInfo(withTenant,{tenantId:base.tenantId,contextId:base.contextId,userId:base.id});return {...base,capabilities:info.canProvision?[...base.capabilities,'hierarchy.read']:base.capabilities,contextKind:info.kind,parentContextId:info.parentId,canProvision:info.canProvision,initialPasswordRequired:Boolean(info.initialPasswordRequired)};}

async function authenticate(req) {
  const accessToken = bearer(req);
  if (!accessToken) fail(401, "AUTH_REQUIRED", "Autenticação obrigatória");
  const result = await query("SELECT * FROM core.get_session($1, 'access')", [tokenHash(accessToken)]);
  if (result.rowCount !== 1) fail(401, "SESSION_INVALID", "Sessão inválida ou expirada");
  const row = result.rows[0];
  return { sessionId: row.session_id, tenantId: row.tenant_id, contextId: row.context_id, userId: row.user_id, role: row.role, user: await enrichedUser(row) };
}

function requireCapability(session, capability) {
  if (!(roleCapabilities[session.role] || new Set()).has(capability)) fail(403, "AUTHORIZATION_DENIED", "Ação não autorizada");
}

async function audit(client, session, action, resourceType, resourceId, correlationId, metadata = {}) {
  await client.query("INSERT INTO core.audit_log (tenant_id, context_id, user_id, action, resource_type, resource_id, correlation_id, metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)", [session.tenantId, session.contextId, session.userId, action, resourceType, resourceId, correlationId, JSON.stringify(metadata)]);
}

async function idempotent(client, req, session, operation, input, execute) {
  return executeIdempotent(client, req.headers["idempotency-key"], session, operation, input, execute);
}

function routeKey(method, pathname) {
  return `${method.toUpperCase()} ${pathname}`;
}

async function issueSession(user, membership) {
  const access = token(32);
  const refresh = token(48);
  const sessionId = randomUUID();
  const scope = { tenantId: membership.tenant_id, contextId: membership.context_id, userId: user.user_id };
  await withTenant(scope, async (client) => {
    await client.query("INSERT INTO core.user_sessions (id,user_id,tenant_id,context_id,access_token_hash,refresh_token_hash,access_expires_at,refresh_expires_at) VALUES ($1,$2,$3,$4,$5,$6,now()+($7||' seconds')::interval,now()+($8||' seconds')::interval)", [sessionId, user.user_id, membership.tenant_id, membership.context_id, tokenHash(access), tokenHash(refresh), config.accessTtlSeconds, config.refreshTtlSeconds]);
    await audit(client, scope, "auth.login.succeeded", "UserSession", sessionId, randomUUID(), { role: membership.role });
  });
  return { access, refresh, expiresIn: config.accessTtlSeconds };
}

async function handlePublic(req, res, url, correlationId) {
  if(await serveStreamPreview(req,res,url,correlationId)) return;
  const key = routeKey(req.method, url.pathname);
  if (key === "GET /health") {
    send(res, 200, { status: "ok", service: "noduos-api", uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) }, correlationId);
    return true;
  }
  if (key === "GET /ready") {
    await query("SELECT 1");
    send(res, 200, { status: "ready" }, correlationId);
    return true;
  }
  if (key === "GET /metrics") {
    const body = Object.entries(metrics).map(([name, value]) => `noduos_${name} ${value}`).join("\n") + "\n";
    res.writeHead(200, { "content-type": "text/plain; version=0.0.4", "cache-control": "no-store" });
    res.end(body);
    return true;
  }
  if (key === "GET /v1/control/bootstrap/status") {
    const result = await query("SELECT core.bootstrap_status() AS initialized");
    send(res, 200, { initialized: result.rows[0].initialized }, correlationId);
    return true;
  }
  if (key === "POST /v1/auth/login") {
    rateLimit(`login:${clientIp(req)}`, 5, 15 * 60 * 1000);
    const body = await readJson(req);
    const email = text(body.email, "email", 254).toLowerCase();
    const password = text(body.password, "password", 256);
    const users = await query("SELECT * FROM core.get_login_user($1)", [email]);
    if (users.rowCount !== 1 || !(await verifyPassword(password, users.rows[0].password_salt, users.rows[0].password_hash, users.rows[0].password_params))) {
      metrics.loginsDenied += 1;
      await new Promise((resolve) => setTimeout(resolve, 250));
      fail(401, "LOGIN_DENIED", "Credenciais inválidas");
    }
    const memberships = await query("SELECT * FROM core.get_login_contexts($1)", [users.rows[0].user_id]);
    const requested = body.contextId;
    const membership = requested ? memberships.rows.find((item) => item.context_id === requested) : memberships.rows[0];
    if (!membership) fail(403, "CONTEXT_DENIED", "Nenhum contexto autorizado");
    const issued = await issueSession(users.rows[0], membership);
    metrics.loginsOk += 1;
    send(res, 200, { accessToken: issued.access, expiresIn: issued.expiresIn, user: await enrichedUser({ ...users.rows[0], ...membership }) }, correlationId, { "set-cookie": refreshCookie(issued.refresh) });
    return true;
  }
  if (key === "POST /v1/auth/refresh") {
    sameOrigin(req);
    rateLimit(`refresh:${clientIp(req)}`, 30, 15 * 60 * 1000);
    const refresh = cookies(req).noduos_refresh;
    if (!refresh) fail(401, "REFRESH_REQUIRED", "Sessão expirada");
    const found = await query("SELECT * FROM core.get_session($1, 'refresh')", [tokenHash(refresh)]);
    if (found.rowCount !== 1) fail(401, "REFRESH_INVALID", "Sessão expirada");
    const row = found.rows[0];
    const nextAccess = token(32);
    const nextRefresh = token(48);
    const scope = { tenantId: row.tenant_id, contextId: row.context_id, userId: row.user_id };
    await withTenant(scope, async (client) => {
      await rotateSession(client, {sessionId:row.session_id, ...scope,
        previousRefreshHash:tokenHash(refresh), nextAccessHash:tokenHash(nextAccess), nextRefreshHash:tokenHash(nextRefresh),
        accessTtlSeconds:config.accessTtlSeconds, refreshTtlSeconds:config.refreshTtlSeconds});
      await audit(client, scope, "auth.session.refreshed", "UserSession", row.session_id, correlationId);
    });
    send(res, 200, { accessToken: nextAccess, expiresIn: config.accessTtlSeconds, user: await enrichedUser(row) }, correlationId, { "set-cookie": refreshCookie(nextRefresh) });
    return true;
  }
  return false;
}

async function collection(req, res, session, correlationId, configItem) {
  requireCapability(session, `${configItem.name}.read`);
  if (req.method === "GET") {
    const rows = await withTenant(session, (client) => client.query(configItem.listSql, [session.tenantId, session.contextId]));
    send(res, 200, { items: rows.rows }, correlationId);
    return;
  }
  if (req.method === "POST") {
    requireCapability(session, `${configItem.name}.write`);
    const body = await readJson(req);
    const data = configItem.validate(body);
    const outcome = await withTenant(session, async (client) => idempotent(client, req, session, `${configItem.name}.create`, data.values, async () => {
      const id = randomUUID();
      const values = [id, session.tenantId, session.contextId, ...data.values];
      const created = await client.query(configItem.insertSql, values);
      await audit(client, session, `${configItem.name}.created`, configItem.resourceType, id, correlationId, data.audit);
      return { status: 201, body: created.rows[0] };
    }));
    send(res, outcome.status, outcome.body, correlationId, outcome.replayed ? { "idempotency-replayed": "true" } : {});
    return;
  }
  fail(405, "METHOD_NOT_ALLOWED", "Método não permitido");
}

const collections = {
  "/v1/spaces": {
    name: "spaces", resourceType: "Space",
    listSql: "SELECT id,name,status,created_at FROM ops.spaces WHERE tenant_id=$1 AND context_id=$2 ORDER BY created_at DESC LIMIT 200",
    insertSql: "INSERT INTO ops.spaces (id,tenant_id,context_id,name,status) VALUES ($1,$2,$3,$4,'active') RETURNING id,name,status,created_at",
    validate: (body) => { const name = text(body.name, "name", 120); return { values: [name], audit: { name } }; },
  },
  "/v1/people": {
    name: "people", resourceType: "Person",
    listSql: "SELECT id,name,email,status,created_at FROM ops.people WHERE tenant_id=$1 AND context_id=$2 ORDER BY created_at DESC LIMIT 200",
    insertSql: "INSERT INTO ops.people (id,tenant_id,context_id,name,email,status) VALUES ($1,$2,$3,$4,$5,'active') RETURNING id,name,email,status,created_at",
    validate: (body) => { const name = text(body.name, "name", 120); const email = text(body.email, "email", 254, false)?.toLowerCase() || null; if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "VALIDATION_ERROR", "email inválido"); return { values: [name, email], audit: { name } }; },
  },
  "/v1/devices": {
    name: "devices", resourceType: "Device",
    listSql: "SELECT id,name,kind,status,created_at FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 ORDER BY created_at DESC LIMIT 200",
    insertSql: "INSERT INTO ops.devices (id,tenant_id,context_id,name,kind,status) VALUES ($1,$2,$3,$4,$5,'offline') RETURNING id,name,kind,status,created_at",
    validate: (body) => { const name = text(body.name, "name", 120); const kind = text(body.kind, "kind", 60); return { values: [name, kind], audit: { name, kind } }; },
  },
};

function safeModuleData(body) {
  if (!body || Array.isArray(body) || typeof body !== "object") fail(400, "VALIDATION_ERROR", "dados inválidos");
  const entries = Object.entries(body);
  if (entries.length === 0 || entries.length > 32) fail(400, "VALIDATION_ERROR", "quantidade de campos inválida");
  const data = {};
  for (const [key, value] of entries) {
    if (protectedModuleField(key)) fail(400, "MODULE_FIELD_FORBIDDEN", "Campo reservado ou sensível exige contrato específico");
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) fail(400, "VALIDATION_ERROR", "campo inválido");
    if (value !== null && !["string","number","boolean"].includes(typeof value)) fail(400, "VALIDATION_ERROR", `${key} inválido`);
    if (typeof value === "string" && value.trim().length > 1000) fail(400, "VALIDATION_ERROR", `${key} excede o limite`);
    data[key] = typeof value === "string" ? value.trim() : value;
  }
  if (typeof data.name !== "string" || !data.name) fail(400, "VALIDATION_ERROR", "name é obrigatório");
  return data;
}

async function moduleCollection(req, res, session, correlationId, moduleId, resource) {
  requireModuleResource(moduleId, resource);
  requireCapability(session, `${moduleId}.read`);
  const outcome = await withTenant(session, async (client) => {
    const entitlement = await client.query("SELECT true AS enabled FROM core.effective_modules() WHERE module_id=$1", [moduleId]);
    if (!entitlement.rows[0]?.enabled) fail(403, "MODULE_DISABLED", "Módulo não contratado para este contexto");
    if (req.method === "GET") {
      const rows = await client.query("SELECT id,status,data,created_at,updated_at FROM ops.module_records WHERE tenant_id=$1 AND context_id=$2 AND module_id=$3 AND resource=$4 ORDER BY created_at DESC LIMIT 300", [session.tenantId,session.contextId,moduleId,resource]);
      return { status: 200, body: { items: rows.rows.map(publicModuleRecord) } };
    }
    if (req.method === "POST") {
      requireCapability(session, `${moduleId}.write`);
      const data = safeModuleData(await readJson(req));
      return idempotent(client, req, session, `${moduleId}.${resource}.create`, data, async () => {
        const id = randomUUID();
        const created = await client.query("INSERT INTO ops.module_records(id,tenant_id,context_id,module_id,resource,status,data,created_by) VALUES($1,$2,$3,$4,$5,'active',$6::jsonb,$7) RETURNING id,status,data,created_at", [id,session.tenantId,session.contextId,moduleId,resource,JSON.stringify(data),session.user.id]);
        await audit(client, session, "module.record.created", `${moduleId}:${resource}`, id, correlationId, { moduleId, resource });
        const row = created.rows[0]; return { status: 201, body: publicModuleRecord(row) };
      });
    }
    fail(405, "METHOD_NOT_ALLOWED", "Método não permitido");
  });
  send(res, outcome.status, outcome.body, correlationId, outcome.replayed ? { "idempotency-replayed": "true" } : {});
}

function ipv4(value) {
  if (typeof value !== "string") return false;
  const parts=value.split("."); return parts.length===4 && parts.every((part)=>/^\d{1,3}$/.test(part)&&Number(part)>=0&&Number(part)<=255);
}
function cidr(value) {
  if (typeof value !== "string" || !value.includes("/")) return false;
  const [address,prefix]=value.split("/"); return ipv4(address) && /^\d{1,2}$/.test(prefix) && Number(prefix)>=8 && Number(prefix)<=32;
}
function ipNumber(value) { return value.split(".").reduce((result,part)=>((result<<8)|Number(part))>>>0,0); }
function ipString(value) { return [24,16,8,0].map((shift)=>(value>>>shift)&255).join("."); }
function subnet(value) {
  if(!cidr(value)) return null;
  const [address,prefixText]=value.split("/"); const prefix=Number(prefixText); const mask=prefix===0?0:(0xffffffff<<(32-prefix))>>>0; const network=ipNumber(address)&mask; const size=2**(32-prefix);
  return {network:network>>>0,prefix,size,canonical:`${ipString(network>>>0)}/${prefix}`,first:(network+1)>>>0,last:(network+size-2)>>>0};
}
function addressInSubnet(address,range) { if(!ipv4(address)||!range)return false; const value=ipNumber(address); return value>=range.first&&value<=range.last; }
const scanPorts=[80,443,554,8000,8080,8888,8728,8729];
async function rtspProbe(host,port) { return new Promise((resolve)=>{let settled=false;let response="";let socket;const done=(result)=>{if(settled)return;settled=true;socket?.destroy();resolve(result);};socket=net.createConnection({host,port},()=>{socket.write("OPTIONS rtsp://"+host+":"+port+"/cam/realmonitor?channel=1&subtype=0 RTSP/1.0\r\nCSeq: 1\r\nUser-Agent: NodeOS/1.0\r\n\r\n");});socket.setTimeout(3500);socket.on("timeout",()=>done({reachable:false,detail:"Tempo esgotado ao aguardar resposta RTSP."}));socket.on("error",()=>done({reachable:false,detail:"Não foi possível alcançar a porta RTSP."}));socket.on("data",chunk=>{response+=chunk.toString("utf8");const match=response.match(/^RTSP\/\d\.\d\s+(\d{3})/m);if(match){const code=Number(match[1]);done({reachable:true,code,detail:"Servidor RTSP respondeu com código "+code+"."});}});}); }
function tcpOpen(host,port,timeout=450) { return new Promise((resolve)=>{const socket=net.createConnection({host,port});let settled=false;const done=(value)=>{if(settled)return;settled=true;socket.destroy();resolve(value);};socket.setTimeout(timeout);socket.once("connect",()=>done(true));socket.once("timeout",()=>done(false));socket.once("error",()=>done(false));}); }
async function httpFingerprint(host,ports) {
  for(const port of ports.filter((item)=>[80,443,8000,8080,8888].includes(item))){const scheme=port===443?"https":"http";try{const response=await fetch(`${scheme}://${host}:${port}/`,{signal:AbortSignal.timeout(1200),redirect:"error"});const body=(await readBoundedText(response)).toLowerCase();const server=(response.headers.get("server")||"").toLowerCase();const haystack=`${server} ${body}`;if(haystack.includes("hikvision")||haystack.includes("isapi"))return {vendor:"hikvision",kind:"facial",protocol:"hikvision_isapi",confidence:"high",scheme,port};if(haystack.includes("intelbras"))return {vendor:"intelbras",kind:"facial",protocol:"intelbras_http",confidence:"high",scheme,port};if(haystack.includes("routeros")||haystack.includes("mikrotik"))return {vendor:"mikrotik",kind:"router",protocol:"mikrotik_rest",confidence:"high",scheme,port};try{const onvif=await fetch(`${scheme}://${host}:${port}/onvif/device_service`,{method:"POST",signal:AbortSignal.timeout(900),redirect:"error"});await onvif.body?.cancel();if([200,400,401,403,405].includes(onvif.status))return {vendor:"onvif",kind:"camera",protocol:"onvif",confidence:"medium",scheme,port};}catch{ }return {vendor:"unknown",kind:ports.includes(554)?"camera":"network",protocol:ports.includes(554)?"rtsp":null,confidence:"low",scheme,port};}catch{ }}
  return {vendor:"unknown",kind:ports.includes(554)?"camera":"network",protocol:ports.includes(554)?"rtsp":null,confidence:"low",scheme:null,port:ports[0]||null};
}
async function discoverSubnet(value,routerIp) {
  const range=subnet(value); if(!range||range.size>512)fail(400,"DISCOVERY_SUBNET_TOO_LARGE","A varredura aceita no máximo 512 endereços");
  const hosts=[];for(let current=range.first;current<=range.last;current++){const host=ipString(current);if(host!==routerIp)hosts.push(host);if(current===0xffffffff)break;}
  const results=[];let cursor=0;async function worker(){while(cursor<hosts.length){const host=hosts[cursor++];const states=await Promise.all(scanPorts.map(async(port)=>[port,await tcpOpen(host,port)]));const ports=states.filter(([,open])=>open).map(([port])=>port);if(!ports.length)continue;const profile=await httpFingerprint(host,ports);if(profile.vendor==="mikrotik")continue;results.push({ipAddress:host,openPorts:ports,vendor:profile.vendor,discoveryKind:profile.protocol||"network_candidate",recommendedName:`${profile.vendor==="unknown"?"Dispositivo":profile.vendor} ${host}`,recommendedDeviceType:profile.kind,recommendedIntegrationProtocol:profile.protocol,recommendedApiScheme:profile.scheme,recommendedApiPort:profile.port,confidence:profile.confidence});}}
  await Promise.all(Array.from({length:Math.min(32,hosts.length)},()=>worker()));return results.sort((a,b)=>a.ipAddress.localeCompare(b.ipAddress,undefined,{numeric:true}));
}
async function saveDeviceSecret(deviceId,username,password) {
  if(!password)return null; const encoded=process.env.DEVICE_SECRET_KEY||"";let key;try{key=Buffer.from(encoded,"base64");}catch{fail(503,"DEVICE_SECRET_STORE_UNAVAILABLE","Cofre de credenciais indisponível");}if(key.length!==32)fail(503,"DEVICE_SECRET_STORE_UNAVAILABLE","Cofre de credenciais indisponível");
  const iv=randomBytes(12);const cipher=createCipheriv("aes-256-gcm",key,iv);const encrypted=Buffer.concat([cipher.update(JSON.stringify({username,password}),"utf8"),cipher.final()]);const tag=cipher.getAuthTag();const directory=process.env.DEVICE_SECRET_DIR||"/opt/noduos/shared/secrets/device-credentials";await mkdir(directory,{recursive:true,mode:0o700});await writeFile(path.join(directory,`${deviceId}.json`),JSON.stringify({v:1,iv:iv.toString("base64"),tag:tag.toString("base64"),data:encrypted.toString("base64")}),{mode:0o600,flag:"wx"});return `device-credential:${deviceId}`;
}
async function decryptDeviceSecret(deviceId) { const encoded=process.env.DEVICE_SECRET_KEY||"";let key;try{key=Buffer.from(encoded,"base64");}catch{fail(503,"DEVICE_SECRET_STORE_UNAVAILABLE","Cofre de credenciais indisponível");}if(key.length!==32)fail(503,"DEVICE_SECRET_STORE_UNAVAILABLE","Cofre de credenciais indisponível");let stored;try{stored=JSON.parse(await readFile(path.join(process.env.DEVICE_SECRET_DIR||"/opt/noduos/shared/secrets/device-credentials",deviceId+".json"),"utf8"));}catch{fail(409,"STREAM_CREDENTIALS_REQUIRED","Cadastre as credenciais da câmera antes de abrir a prévia.");}try{const decipher=createDecipheriv("aes-256-gcm",key,Buffer.from(stored.iv,"base64"));decipher.setAuthTag(Buffer.from(stored.tag,"base64"));return JSON.parse(Buffer.concat([decipher.update(Buffer.from(stored.data,"base64")),decipher.final()]).toString("utf8"));}catch{fail(503,"DEVICE_SECRET_STORE_UNAVAILABLE","Não foi possível ler as credenciais da câmera.");} }
function previewDirectory(previewId) { return path.join(process.env.STREAM_PREVIEW_DIR||"/opt/noduos/shared/stream-previews",previewId); }
function stopStreamPreview(previewId) { const preview=streamPreviews.get(previewId);if(!preview)return;clearTimeout(preview.timer);if(preview.process&&!preview.process.killed)preview.process.kill("SIGTERM");streamPreviews.delete(previewId);void rm(preview.directory,{recursive:true,force:true}); }
async function previewStatus(preview) { let bytes=0;try{for(const name of await readdir(preview.directory)){if(name.endsWith(".ts"))bytes+=(await stat(path.join(preview.directory,name))).size;}}catch{}const elapsed=Math.max(1,(Date.now()-preview.startedAt)/1000);const ready=bytes>0;return {state:preview.failed?"failed":ready?"ready":"starting",bitrateKbps:Math.round(bytes*8/elapsed/1000),bytes,startedAt:preview.startedAt,expiresAt:preview.expiresAt,message:preview.failed?"Não foi possível iniciar o vídeo. Verifique usuário, senha e RTSP da câmera.":ready?"Recebendo vídeo ao vivo.":"Conectando à câmera…"}; }
async function startStreamPreview(device) { for(const [id,preview] of streamPreviews){if(preview.deviceId===device.id)stopStreamPreview(id);}const credentials=await decryptDeviceSecret(device.id);if(!credentials.username||!credentials.password)fail(409,"STREAM_CREDENTIALS_REQUIRED","Cadastre usuário e senha da câmera antes de abrir a prévia.");const previewId=token(32);const directory=previewDirectory(previewId);await mkdir(directory,{recursive:true,mode:0o700});const profile=device.profile_id?deviceProfileById(device.profile_id):null;const streamPath=profile?.streamPath||"cam/realmonitor?channel=1&subtype=0";const address="rtsp://"+encodeURIComponent(credentials.username)+":"+encodeURIComponent(credentials.password)+"@"+device.ip_address+":"+(Number(device.api_port)||554)+"/"+streamPath;const output=path.join(directory,"index.m3u8");const process=spawn("ffmpeg",["-nostdin","-loglevel","warning","-rtsp_transport","tcp","-i",address,"-an","-c:v","libx264","-preset","veryfast","-tune","zerolatency","-pix_fmt","yuv420p","-g","25","-sc_threshold","0","-f","hls","-hls_time","1","-hls_list_size","6","-hls_flags","delete_segments+append_list","-hls_segment_filename",path.join(directory,"segment-%04d.ts"),output],{stdio:["ignore","ignore","ignore"]});const preview={id:previewId,deviceId:device.id,directory,process,startedAt:Date.now(),expiresAt:Date.now()+120000,failed:false,timer:null};preview.timer=setTimeout(()=>stopStreamPreview(previewId),120000);process.once("error",()=>{preview.failed=true;});process.once("close",code=>{if(code!==0&&Date.now()<preview.expiresAt)preview.failed=true;});setTimeout(async()=>{const status=await previewStatus(preview);if(!status.bytes)preview.failed=true;},25000);streamPreviews.set(previewId,preview);return {previewId,playlistUrl:"/api/v1/stream-preview/"+previewId+"/index.m3u8",statusUrl:"/api/v1/stream-preview/"+previewId+"/status",expiresAt:preview.expiresAt}; }
async function serveStreamPreview(req,res,url,correlationId) { const match=url.pathname.match(/^\/v1\/stream-preview\/([A-Za-z0-9_-]{40,})\/(index\.m3u8|segment-\d+\.ts|status)$/);if(!match||req.method!=="GET")return false;const preview=streamPreviews.get(match[1]);if(!preview||preview.expiresAt<Date.now()){if(preview)stopStreamPreview(match[1]);send(res,404,{error:{code:"STREAM_PREVIEW_EXPIRED",message:"Prévia expirada."}},correlationId);return true;}if(match[2]==="status"){send(res,200,await previewStatus(preview),correlationId);return true;}const file=path.join(preview.directory,match[2]);try{const data=await readFile(file);res.writeHead(200,{"content-type":match[2].endsWith(".m3u8")?"application/vnd.apple.mpegurl":"video/mp2t","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer","x-correlation-id":correlationId,"content-length":data.length});res.end(data);}catch{res.writeHead(404,{"cache-control":"no-store","x-correlation-id":correlationId});res.end();}return true; }
function wireguardProfile() {
  return {
    interfaceName: process.env.WIREGUARD_SERVER_INTERFACE_NAME || "wg0",
    endpointHost: process.env.WIREGUARD_SERVER_ENDPOINT_HOST || "",
    endpointPort: Number(process.env.WIREGUARD_SERVER_ENDPOINT_PORT || 51820),
    serverAddress: process.env.WIREGUARD_SERVER_TUNNEL_ADDRESS || "10.66.0.1/24",
    serverPublicKey: process.env.WIREGUARD_SERVER_PUBLIC_KEY || "",
    clientPool: process.env.WIREGUARD_CLIENT_POOL || "10.66.0.0/24",
  };
}
function mikrotikScript(tunnel, profile) {
  const safeName=String(tunnel.name).replace(/["\\\r\n]/g,""); const iface=String(tunnel.interface_name).replace(/[^A-Za-z0-9_.-]/g,"");
  const serverHost=profile.serverAddress.split("/")[0]; const clientIp=String(tunnel.client_tunnel_address).split("/")[0];
  return [
    `# NodeOS | ${safeName} | execute como um unico bloco`,
    `:if ([:len [/interface/wireguard find where name="${iface}"]] = 0) do={ /interface/wireguard add name="${iface}" listen-port=51820 mtu=1420 comment="NodeOS - ${safeName}" }`,
    `:if ([:len [/ip/address find where address="${tunnel.client_tunnel_address}" and interface="${iface}"]] = 0) do={ /ip/address add address=${tunnel.client_tunnel_address} interface="${iface}" comment="NodeOS WireGuard" }`,
    `:if ([:len [/interface/wireguard/peers find where interface="${iface}" and public-key="${profile.serverPublicKey}"]] = 0) do={ /interface/wireguard/peers add interface="${iface}" public-key="${profile.serverPublicKey}" endpoint-address=${profile.endpointHost} endpoint-port=${profile.endpointPort} allowed-address=${serverHost}/32 persistent-keepalive=25s comment="NodeOS Server" }`,
    `:local nodeosRoute [/ip/route find where comment="NodeOS - servidor via WireGuard"]`,
    `:if ([:len $nodeosRoute] = 0) do={ :if ([:len [/ip/route find where dst-address="${serverHost}/32" and gateway="${iface}" and disabled=no]] = 0) do={ /ip/route add dst-address=${serverHost}/32 gateway="${iface}" comment="NodeOS - servidor via WireGuard" } } else={ /ip/route set $nodeosRoute dst-address=${serverHost}/32 gateway="${iface}" disabled=no }`,
    `:if ([:len [/ip/route find where dst-address="${serverHost}/32" and gateway="${iface}" and disabled=no]] = 0) do={ :error "NodeOS: rota privada do servidor não foi criada" }`,
    `/ip/route print detail where dst-address="${serverHost}/32"`,
    `:if (([:len [/interface/list find where name="LAN"]] > 0) and ([:len [/interface/list/member find where list="LAN" and interface="${iface}"]] = 0)) do={ /interface/list/member add list=LAN interface="${iface}" comment="NodeOS WireGuard" }`,
    `:if ([:len [/ip/firewall/filter find where comment="NodeOS WG input"]] = 0) do={ /ip/firewall/filter add chain=input action=accept src-address=${profile.clientPool} comment="NodeOS WG input" }`,
    `:if ([:len [/ip/firewall/filter find where comment="NodeOS WG forward in"]] = 0) do={ /ip/firewall/filter add chain=forward action=accept src-address=${profile.clientPool} dst-address=${tunnel.remote_subnet} comment="NodeOS WG forward in" }`,
    `:if ([:len [/ip/firewall/filter find where comment="NodeOS WG forward out"]] = 0) do={ /ip/firewall/filter add chain=forward action=accept src-address=${tunnel.remote_subnet} dst-address=${profile.clientPool} comment="NodeOS WG forward out" }`,
    `/interface/wireguard disable [find where name="${iface}"]`,
    `:delay 1s`,
    `/interface/wireguard enable [find where name="${iface}"]`,
    `/interface/wireguard print detail where name="${iface}"`,
    `/ping ${serverHost} count=5 src-address=${clientIp}`,
  ].join("\n");
}
function publicKeyCommand(tunnel){return `/interface/wireguard print detail where name="${String(tunnel.interface_name).replace(/[^A-Za-z0-9_.-]/g,"")}"`;}
async function wg(args) { return execFile("/usr/bin/wg",args,{timeout:5000,maxBuffer:1024*1024}); }
async function ip(args) { return execFile("/usr/sbin/ip",args,{timeout:5000,maxBuffer:1024*1024}); }
function peerRuntime(dump, publicKey) {
  const now=Math.floor(Date.now()/1000); for(const line of dump.trim().split("\n").slice(1)){const c=line.split("\t"); if(c[0]===publicKey){const handshake=Number(c[4]||0); return {peerFound:true,latestHandshakeAt:handshake?new Date(handshake*1000).toISOString():null,handshakeAgeSeconds:handshake?now-handshake:null,rxBytes:Number(c[5]||0),txBytes:Number(c[6]||0),connected:handshake>0&&now-handshake<180};}} return {peerFound:false,latestHandshakeAt:null,handshakeAgeSeconds:null,rxBytes:0,txBytes:0,connected:false};
}
function protectedNetworks() {
  return [...new Set([wireguardProfile().clientPool,wireguardProfile().serverAddress,
    ...Object.values(networkInterfaces()).flat().filter(item=>item?.family==="IPv4"&&!item.internal).map(item=>item.cidr)])];
}
function wizardNetwork(tunnel) { return validateRemoteNetwork(tunnel.remote_subnet,tunnel.router_ip,protectedNetworks()); }
async function enabledModules(session,...ids) { await withTenant(session,client=>requireEnabledModules(client,session,ids)); }
async function condominiumOnboarding(req,res,url,session,correlationId) {
  requireCapability(session,"condo.management.read");
  await enabledModules(session,"condo.management");
  if(url.pathname==="/v1/condominiums"&&req.method==="GET"){
    const rows=await withTenant(session,(client)=>client.query("SELECT c.*, (SELECT count(*)::int FROM ops.devices d WHERE d.tenant_id=c.tenant_id AND d.context_id=c.context_id AND d.condominium_id=c.id) AS device_count, t.id AS tunnel_id,t.status AS tunnel_status,t.remote_subnet,t.router_ip FROM ops.condominiums c LEFT JOIN LATERAL (SELECT id,status,remote_subnet,router_ip FROM ops.network_tunnels WHERE tenant_id=c.tenant_id AND context_id=c.context_id AND condominium_id=c.id ORDER BY created_at DESC LIMIT 1) t ON true WHERE c.tenant_id=$1 AND c.context_id=$2 ORDER BY c.created_at DESC",[session.tenantId,session.contextId]));send(res,200,{items:rows.rows},correlationId);return true;
  }
  if(url.pathname==="/v1/condominiums"&&req.method==="POST"){
    if(session.user.parentContextId||session.user.contextKind==='master'||session.user.contextKind==='partner')fail(409,'USE_HIERARCHY','Crie o cliente pela carteira do parceiro. No contexto do cliente, use o cadastro já provisionado.');
    requireCapability(session,"condo.management.write");const body=await readJson(req);const name=text(body.name,"name",120);const document=text(body.document,"document",32,false);const address=text(body.address,"address",240,false);const city=text(body.city,"city",100,false);const state=text(body.state,"state",2,false)?.toUpperCase()||null;
    const outcome=await withTenant(session,(client)=>idempotent(client,req,session,"condo.management.create",{ name, document, address, city, state },async()=>{const id=randomUUID();const result=await client.query("INSERT INTO ops.condominiums(id,tenant_id,context_id,name,document,address,city,state,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",[id,session.tenantId,session.contextId,name,document,address,city,state,session.userId]);await audit(client,session,"condominium.created","Condominium",id,correlationId,{name});return {status:201,body:result.rows[0]};}));send(res,outcome.status,outcome.body,correlationId);return true;
  }
  const deviceMatch=url.pathname.match(/^\/v1\/condominiums\/([0-9a-f-]{36})\/devices\/([0-9a-f-]{36})(?:\/(probe|stream-test|stream-preview))?$/i);
  if(deviceMatch){
    const [,scopedCondominiumId,deviceId,deviceAction]=deviceMatch;if(!safeUuid(scopedCondominiumId)||!safeUuid(deviceId))fail(400,"VALIDATION_ERROR","Dispositivo inválido");
    const found=await withTenant(session,client=>client.query("SELECT id,name,kind,status,ip_address,vendor,device_model,profile_id,integration_protocol,api_scheme,api_port,credential_secret_ref FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4",[deviceId,session.tenantId,session.contextId,scopedCondominiumId]));const device=found.rows[0];if(!device)fail(404,"NOT_FOUND","Dispositivo não encontrado");
    if(deviceAction==="probe"&&req.method==="POST"){requireCapability(session,"condo.devices.read");const reachable=await tcpOpen(String(device.ip_address),Number(device.api_port)||80);const status=reachable?"online":"offline";await withTenant(session,client=>client.query("UPDATE ops.devices SET status=$1,updated_at=now() WHERE id=$2 AND tenant_id=$3 AND context_id=$4",[status,deviceId,session.tenantId,session.contextId]));send(res,200,{...device,status},correlationId);return true;}
    if(deviceAction==="stream-preview"&&req.method==="POST"){requireCapability(session,"condo.devices.read");if(!["camera","nvr"].includes(device.kind))fail(422,"UNSUPPORTED_DEVICE","Prévia disponível apenas para câmeras e gravadores");let preview;try{preview=await startStreamPreview(device);}catch(error){log({level:"error",event:"stream_preview_failed",code:error?.code||"UNKNOWN",syscall:error?.syscall||null,path:error?.path||null});throw error;}await withTenant(session,client=>audit(client,session,"device.stream_preview","Device",deviceId,correlationId,{expiresAt:preview.expiresAt}));send(res,201,preview,correlationId);return true;}
    if(deviceAction==="stream-test"&&req.method==="POST"){requireCapability(session,"condo.devices.read");if(!["camera","nvr"].includes(device.kind))fail(422,"UNSUPPORTED_DEVICE","Teste de streaming disponível apenas para câmeras e gravadores");const port=Number(device.api_port)||554;const stream=await rtspProbe(String(device.ip_address),port);const status=stream.reachable?"online":"offline";await withTenant(session,client=>client.query("UPDATE ops.devices SET status=$1,updated_at=now() WHERE id=$2 AND tenant_id=$3 AND context_id=$4",[status,deviceId,session.tenantId,session.contextId]));send(res,200,{ok:true,stream:{...stream,port},device:{...device,status}},correlationId);return true;}
    if(!deviceAction&&req.method==="PATCH"){requireCapability(session,"condo.devices.write");const body=await readJson(req);const name=text(body.name,"name",120);const vendor=text(body.vendor,"vendor",60,false);const protocol=text(body.integrationProtocol,"integrationProtocol",80,false);const scheme=text(body.apiScheme,"apiScheme",8,false);if(scheme&&!['http','https','rtsp'].includes(scheme))fail(400,"VALIDATION_ERROR","Protocolo de acesso inválido");const port=body.apiPort===null||body.apiPort===undefined?null:Number(body.apiPort);if(port!==null&&(!Number.isInteger(port)||port<1||port>65535))fail(400,"VALIDATION_ERROR","Porta inválida");const updated=await withTenant(session,async client=>{const result=await client.query("UPDATE ops.devices SET name=$1,vendor=$2,integration_protocol=$3,api_scheme=$4,api_port=$5,updated_at=now() WHERE id=$6 AND tenant_id=$7 AND context_id=$8 RETURNING id,name,kind,status,ip_address,vendor,device_model,profile_id,integration_protocol,api_scheme,api_port",[name,vendor,protocol,scheme,port,deviceId,session.tenantId,session.contextId]);await audit(client,session,"device.updated","Device",deviceId,correlationId,{name,vendor,protocol,scheme,port});return result.rows[0];});send(res,200,updated,correlationId);return true;}
    if(!deviceAction&&req.method==="DELETE"){requireCapability(session,"condo.devices.write");await withTenant(session,async client=>{await client.query("DELETE FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4",[deviceId,session.tenantId,session.contextId,scopedCondominiumId]);await audit(client,session,"device.deleted","Device",deviceId,correlationId,{name:device.name,ipAddress:String(device.ip_address)});});if(device.credential_secret_ref){try{await unlink(path.join(process.env.DEVICE_SECRET_DIR||"/opt/noduos/shared/secrets/device-credentials",deviceId+".json"));}catch(error){if(error?.code!=="ENOENT")throw error;}}send(res,204,{},correlationId);return true;}
    fail(405,"METHOD_NOT_ALLOWED","Método não permitido");
  }
  const match=url.pathname.match(/^\/v1\/condominiums\/([0-9a-f-]{36})(?:\/(discover|devices))?$/i);if(!match)return false;if(!safeUuid(match[1]))fail(400,"VALIDATION_ERROR","Condomínio inválido");const condominiumId=match[1];const action=match[2];
  const condoResult=await withTenant(session,(client)=>client.query("SELECT * FROM ops.condominiums WHERE id=$1 AND tenant_id=$2 AND context_id=$3",[condominiumId,session.tenantId,session.contextId]));const condo=condoResult.rows[0];if(!condo)fail(404,"NOT_FOUND","Condomínio não encontrado");
  if(!action&&req.method==="GET"){send(res,200,condo,correlationId);return true;}
  if(action==="devices"&&req.method==="GET"){requireCapability(session,"condo.devices.read");await enabledModules(session,"condo.devices");const rows=await withTenant(session,(client)=>client.query("SELECT id,name,kind,status,ip_address,vendor,device_model,profile_id,integration_protocol,api_scheme,api_port,created_at FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 ORDER BY created_at DESC",[session.tenantId,session.contextId,condominiumId]));send(res,200,{items:rows.rows},correlationId);return true;}
  if(action==="discover"&&req.method==="POST"){
    requireCapability(session,"condo.network.write");await enabledModules(session,"condo.network","condo.devices");rateLimit(`discovery:${session.tenantId}:${condominiumId}`,3,5*60*1000);const tunnelResult=await withTenant(session,(client)=>client.query("SELECT * FROM ops.network_tunnels WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND peer_public_key IS NOT NULL ORDER BY created_at DESC LIMIT 1",[session.tenantId,session.contextId,condominiumId]));const tunnel=tunnelResult.rows[0];if(!tunnel)fail(409,"TUNNEL_REQUIRED","Adicione e ative a MikroTik deste condomínio antes da varredura");wizardNetwork(tunnel);const routes=JSON.parse((await ip(["-j","route","get",tunnel.router_ip])).stdout);if(routes[0]?.dev!==wireguardProfile().interfaceName)fail(409,"DISCOVERY_ROUTE_INVALID","A rede do condomínio não está roteada pelo túnel esperado");const runtime=peerRuntime((await wg(["show",wireguardProfile().interfaceName,"dump"])).stdout,tunnel.peer_public_key);if(!runtime.connected)fail(409,"TUNNEL_NOT_CONNECTED","O WireGuard precisa apresentar handshake recente antes da varredura");const discovered=await discoverSubnet(tunnel.remote_subnet,tunnel.router_ip);const registered=await withTenant(session,(client)=>client.query("SELECT ip_address FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3",[session.tenantId,session.contextId,condominiumId]));const known=new Set(registered.rows.map((row)=>row.ip_address));const items=discovered.filter((item)=>!known.has(item.ipAddress));await withTenant(session,(client)=>audit(client,session,"network.discovery.completed","Condominium",condominiumId,correlationId,{count:items.length,subnet:tunnel.remote_subnet}));send(res,200,{condominiumId,subnet:tunnel.remote_subnet,count:items.length,items},correlationId);return true;
  }
  if(action==="devices"&&req.method==="POST"){
    requireCapability(session,"condo.devices.write");await enabledModules(session,"condo.devices","condo.network");if(!safeIdempotencyKey(req.headers["idempotency-key"]))fail(400,"IDEMPOTENCY_KEY_REQUIRED","Idempotency-Key válido é obrigatório");const body=await readJson(req);const profileId=text(body.profileId,"profileId",120,false);const profile=profileId?deviceProfileById(profileId):null;if(profileId&&!profile)fail(400,"DEVICE_PROFILE_UNKNOWN","Perfil de equipamento não reconhecido");if(profile&&profile.status!=="ready")fail(409,"DEVICE_PROFILE_NOT_READY","Este perfil ainda está em homologação");const tunnelResult=await withTenant(session,(client)=>client.query("SELECT remote_subnet,router_ip FROM ops.network_tunnels WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 ORDER BY created_at DESC LIMIT 1",[session.tenantId,session.contextId,condominiumId]));const tunnel=tunnelResult.rows[0];if(!tunnel)fail(409,"TUNNEL_REQUIRED","Cadastre a rede do condomínio antes de importar");const range=wizardNetwork(tunnel);const ipAddress=text(body.ipAddress,"ipAddress",15);validateDeviceAddress(ipAddress,range,tunnel.router_ip);const name=text(body.name,"name",120);const kind=profile?profile.kind:text(body.kind,"kind",60);const vendor=profile?profile.manufacturer:text(body.vendor,"vendor",60,false);const model=profile?profile.model:text(body.model,"model",120,false);const protocol=profile?profile.protocol:text(body.integrationProtocol,"integrationProtocol",80,false);const scheme=profile?profile.scheme:text(body.apiScheme,"apiScheme",8,false);if(scheme&&!['http','https','rtsp'].includes(scheme))fail(400,"VALIDATION_ERROR","Protocolo de acesso inválido");const port=profile?profile.port:(body.apiPort===null||body.apiPort===undefined?null:Number(body.apiPort));if(port!==null&&(!Number.isInteger(port)||port<1||port>65535))fail(400,"VALIDATION_ERROR","Porta inválida");const {username,password,credentialFingerprint}=deviceCredentialInput(body,process.env.DEVICE_SECRET_KEY);const command={condominiumId,ipAddress,name,kind,vendor,model,profileId,protocol,scheme,port,credentialFingerprint};const result=await withTenant(session,async(client)=>idempotent(client,req,session,"condo.devices.import",command,()=>importDevice(client,session,command,{saveSecret:(id)=>saveDeviceSecret(id,username,password),audit:(id,metadata)=>audit(client,session,"device.imported","Device",id,correlationId,metadata)})));let preview=null;let previewError=null;if(["camera","nvr"].includes(kind)&&scheme==="rtsp"&&password){try{preview=await startStreamPreview(result.body);}catch(error){previewError=error?.message||"Não foi possível iniciar a prévia.";}}send(res,result.status,{...result.body,preview,previewError},correlationId,result.replayed?{"idempotency-replayed":"true"}:{});return true;
  }
  fail(405,"METHOD_NOT_ALLOWED","Método não permitido");
}
async function networkWizard(req,res,url,session,correlationId) {
  requireCapability(session,"condo.network.read"); await enabledModules(session,"condo.network"); const profile=wireguardProfile();
  if(url.pathname==="/v1/network/profile"&&req.method==="GET"){send(res,200,{...profile,ready:Boolean(profile.endpointHost&&profile.serverPublicKey)},correlationId);return true;}
  if(url.pathname==="/v1/network/tunnels"&&req.method==="GET"){
    const condominiumId=url.searchParams.get("condominiumId");if(condominiumId&&!safeUuid(condominiumId))fail(400,"VALIDATION_ERROR","Condomínio inválido");
    const result=await withTenant(session,(client)=>client.query("SELECT t.id,t.condominium_id,c.name AS condominium_name,t.name,t.interface_name,t.client_tunnel_address,t.remote_subnet,t.router_ip,t.peer_public_key,t.status,t.last_handshake_at,t.last_error,t.created_at FROM ops.network_tunnels t JOIN ops.condominiums c ON c.id=t.condominium_id AND c.tenant_id=t.tenant_id AND c.context_id=t.context_id WHERE t.tenant_id=$1 AND t.context_id=$2 AND ($3::uuid IS NULL OR t.condominium_id=$3) ORDER BY t.created_at DESC",[session.tenantId,session.contextId,condominiumId||null]));
    send(res,200,{items:result.rows.map((row)=>({...row,mikrotikScript:mikrotikScript(row,profile),publicKeyCommand:publicKeyCommand(row)}))},correlationId);return true;
  }
  if(url.pathname==="/v1/network/tunnels"&&req.method==="POST"){
    requireCapability(session,"condo.network.write"); const body=await readJson(req); const condominiumId=text(body.condominiumId,"condominiumId",36);if(!safeUuid(condominiumId))fail(400,"VALIDATION_ERROR","Condomínio inválido"); const name=text(body.name,"name",120); const remoteSubnet=text(body.remoteSubnet,"remoteSubnet",32); const routerIp=text(body.routerIp,"routerIp",15); const interfaceName=text(body.interfaceName||"wg-nodeos","interfaceName",32);
    validateRemoteNetwork(remoteSubnet,routerIp,protectedNetworks());
    if(!cidr(remoteSubnet)||!ipv4(routerIp)||!/^wg-[A-Za-z0-9_.-]{1,28}$/.test(interfaceName)) fail(400,"VALIDATION_ERROR","Dados de rede inválidos");
    const created=await withTenant(session,async(client)=>idempotent(client,req,session,"condo.network.tunnel.create",{ condominiumId, name, remoteSubnet, routerIp, interfaceName },async()=>{const condo=await client.query("SELECT id FROM ops.condominiums WHERE id=$1 AND tenant_id=$2 AND context_id=$3",[condominiumId,session.tenantId,session.contextId]);if(!condo.rowCount)fail(404,"NOT_FOUND","Condomínio não encontrado");const existing=await client.query("SELECT id FROM ops.network_tunnels WHERE condominium_id=$1 AND status IN ('prepared','active','connected')",[condominiumId]);if(existing.rowCount)fail(409,"TUNNEL_ALREADY_EXISTS","Este condomínio já possui uma MikroTik em implantação");const used=await client.query("SELECT client_tunnel_address FROM ops.network_tunnels"); const taken=new Set(used.rows.map((row)=>row.client_tunnel_address)); let address=""; for(let i=2;i<255;i++){const candidate=`10.66.0.${i}/32`;if(!taken.has(candidate)){address=candidate;break;}} if(!address) fail(409,"POOL_EXHAUSTED","Pool WireGuard esgotado"); const id=randomUUID(); const result=await client.query("INSERT INTO ops.network_tunnels(id,tenant_id,context_id,condominium_id,name,interface_name,client_tunnel_address,remote_subnet,router_ip,status,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'prepared',$10) RETURNING *",[id,session.tenantId,session.contextId,condominiumId,name,interfaceName,address,remoteSubnet,routerIp,session.user.id]); await audit(client,session,"network.tunnel.created","WireGuardTunnel",id,correlationId,{condominiumId,remoteSubnet}); const row=result.rows[0]; return {status:201,body:{...row,mikrotikScript:mikrotikScript(row,profile),publicKeyCommand:publicKeyCommand(row)}};})); send(res,created.status,created.body,correlationId);return true;
  }
  const match=url.pathname.match(/^\/v1\/network\/tunnels\/([0-9a-f-]{36})\/(activate|status)$/i); if(!match)return false;
  const [_,id,action]=match;
  const tunnelResult=await withTenant(session,(client)=>client.query("SELECT * FROM ops.network_tunnels WHERE id=$1 AND tenant_id=$2 AND context_id=$3",[id,session.tenantId,session.contextId])); const tunnel=tunnelResult.rows[0]; if(!tunnel)fail(404,"NOT_FOUND","Túnel não encontrado");
  if(action==="activate"&&req.method==="POST"){
    requireCapability(session,"condo.network.write"); wizardNetwork(tunnel); const body=await readJson(req); const publicKey=text(body.publicKey,"publicKey",64); if(!/^[A-Za-z0-9+/]{43}=$/.test(publicKey))fail(400,"VALIDATION_ERROR","Chave pública WireGuard inválida");
    try{await wg(["set",profile.interfaceName,"peer",publicKey,"allowed-ips",`${tunnel.client_tunnel_address},${tunnel.remote_subnet}`,"persistent-keepalive","25"]);await ip(["route","replace",tunnel.remote_subnet,"dev",profile.interfaceName]);const runtime=peerRuntime((await wg(["show",profile.interfaceName,"dump"])).stdout,publicKey);await withTenant(session,(client)=>client.query("UPDATE ops.network_tunnels SET peer_public_key=$1,status='active',last_error=NULL,updated_at=now() WHERE id=$2",[publicKey,id]));send(res,200,{status:"active",runtime},correlationId);}catch(error){await withTenant(session,(client)=>client.query("UPDATE ops.network_tunnels SET status='error',last_error=$1,updated_at=now() WHERE id=$2",[String(error.message).slice(0,500),id]));fail(502,"WIREGUARD_SYNC_FAILED","Não foi possível sincronizar o peer no servidor");}return true;
  }
  if(action==="status"&&req.method==="GET"){
    const runtime=tunnel.peer_public_key?peerRuntime((await wg(["show",profile.interfaceName,"dump"])).stdout,tunnel.peer_public_key):peerRuntime("",""); if(runtime.latestHandshakeAt)await withTenant(session,(client)=>client.query("UPDATE ops.network_tunnels SET last_handshake_at=$1,status=$2,updated_at=now() WHERE id=$3",[runtime.latestHandshakeAt,runtime.connected?"connected":"active",id]));send(res,200,{...tunnel,runtime},correlationId);return true;
  }
  fail(405,"METHOD_NOT_ALLOWED","Método não permitido");
}

const handleHierarchy=hierarchyHandler({withTenant,readJson,send,fail,idempotent,commercialModules,hashPassword});
async function handlePrivate(req, res, url, correlationId) {
  const session = await authenticate(req);
  if(req.method==="GET"&&url.pathname==="/v1/device-profiles"){requireCapability(session,"condo.devices.read");await enabledModules(session,"condo.devices");send(res,200,{items:deviceProfiles},correlationId);return;}
  if(await handleHierarchy(req,res,url,session,correlationId))return;
  const key = routeKey(req.method, url.pathname);
  if(key==='GET /v1/auth/contexts'){
    const result=await query('SELECT * FROM core.get_login_contexts($1)',[session.userId]);const items=[];
    for(const row of result.rows.filter(row=>row.tenant_id===session.tenantId).slice(0,100)){
      try{items.push(await contextInfo(withTenant,{tenantId:row.tenant_id,contextId:row.context_id,userId:session.userId}));}catch(error){if(error.status!==403)throw error;}
    }
    send(res,200,{items},correlationId);return;
  }
  if(key==='POST /v1/auth/context'){
    sameOrigin(req);const body=await readJson(req);if(!safeUuid(body.contextId))fail(400,'VALIDATION_ERROR','Contexto inválido');
    const access=token(32),refresh=token(48);
    try{await withTenant(session,client=>client.query('SELECT core.switch_context($1,$2,$3,$4,$5,$6,$7,$8)',[session.sessionId,body.contextId,tokenHash(bearer(req)),tokenHash(access),tokenHash(refresh),config.accessTtlSeconds,config.refreshTtlSeconds,correlationId]));}catch(error){throw mapHierarchyError(error);}
    const row=(await query("SELECT * FROM core.get_session($1,'access')",[tokenHash(access)])).rows[0];
    send(res,200,{accessToken:access,expiresIn:config.accessTtlSeconds,user:await enrichedUser(row)},correlationId,{'set-cookie':refreshCookie(refresh)});return;
  }
  if (key === "GET /v1/ui/modules") {
    const result=await withTenant(session,client=>client.query("SELECT module_id FROM core.effective_modules()"));
    send(res,200,{items:result.rows.map(row=>row.module_id).filter(id=>commercialModules.includes(id))},correlationId);
    return;
  }
  if (key === "GET /v1/auth/me") {
    send(res, 200, { user: session.user }, correlationId);
    return;
  }
  if (key === "POST /v1/auth/initial-password") {
    sameOrigin(req);
    if(!session.user.initialPasswordRequired)fail(409,'INITIAL_PASSWORD_NOT_REQUIRED','A senha inicial já foi definida.');
    const body=await readJson(req);const password=text(body.password,'Senha',128);
    const confirmation=text(body.confirmation,'Confirmação',128);
    if(password!==confirmation)fail(400,'PASSWORD_CONFIRMATION_MISMATCH','As senhas não coincidem.');
    const next=await hashPassword(password);
    try{await withTenant(session,client=>client.query('SELECT core.complete_initial_password($1,$2,$3,$4,$5)',[session.sessionId,next.salt,next.hash,JSON.stringify(next.params),correlationId]));}catch(error){throw mapHierarchyError(error);}
    const refreshed=await enrichedUser({user_id:session.userId,email:session.user.email,user_name:session.user.name,tenant_id:session.tenantId,tenant_name:session.user.tenantName,context_id:session.contextId,context_name:session.user.contextName,role:session.role});
    send(res,200,{user:refreshed},correlationId);return;
  }
  if (key === "POST /v1/auth/logout") {
    sameOrigin(req);
    await withTenant(session, async (client) => {
      await client.query("UPDATE core.user_sessions SET revoked_at=now() WHERE id=$1", [session.sessionId]);
      await audit(client, session, "auth.logout", "UserSession", session.sessionId, correlationId);
    });
    send(res, 204, {}, correlationId, { "set-cookie": refreshCookie("", 0) });
    return;
  }
  if (key === "GET /v1/master/health") {
    if (session.user.contextKind !== "master" || !["owner","admin"].includes(session.role)) fail(403,"CONTEXT_DENIED","Disponível apenas para o Master.");
    const platform=(await withTenant(session,client=>client.query('SELECT core.master_health() AS health'))).rows[0].health;
    const memoryTotal=totalmem(),memoryUsed=memoryTotal-freemem();
    send(res,200,{platform,server:{uptimeSeconds:Math.floor(uptime()),cpuCores:cpus().length,load:loadavg().map(value=>Number(value.toFixed(2))),memoryPercent:Math.round(memoryUsed/memoryTotal*100),interfaces:Object.keys(networkInterfaces()).filter(name=>name!=='lo').length,api:'operational',database:'operational'}},correlationId);return;
  }
  if (key === "GET /v1/overview") {
    requireCapability(session, "overview.read");
    const result = await withTenant(session, (client) => client.query("SELECT (SELECT count(*)::int FROM ops.spaces WHERE tenant_id=$1 AND context_id=$2) AS spaces,(SELECT count(*)::int FROM ops.people WHERE tenant_id=$1 AND context_id=$2) AS people,(SELECT count(*)::int FROM ops.devices WHERE tenant_id=$1 AND context_id=$2) AS devices,(SELECT count(*)::int FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND status='online') AS devices_online", [session.tenantId, session.contextId]));
    send(res, 200, result.rows[0], correlationId);
    return;
  }
  if (key === "POST /v1/people/accounts") {
    requireCapability(session, "people.write");
    const body=await readJson(req);
    const name=text(body.name,'Nome',120);
    const email=text(body.email,'E-mail',254).toLowerCase();
    const temporaryPassword=text(body.temporaryPassword,'Senha temporária',128);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'VALIDATION_ERROR','E-mail inválido');
    if(temporaryPassword.length<12)fail(400,'VALIDATION_ERROR','A senha temporária deve ter ao menos 12 caracteres');
    const credential=await hashPassword(temporaryPassword);
    const outcome=await withTenant(session,client=>idempotent(client,req,session,'person.account.provision',{name,email},async()=>{
      try{const result=await client.query('SELECT core.provision_person_account($1,$2,$3,$4,$5,$6,$7) AS data',[randomUUID(),name,email,credential.salt,credential.hash,JSON.stringify(credential.params),correlationId]);return {status:201,body:result.rows[0].data};}
      catch(error){if(error?.code==='23505')fail(409,'PERSON_ACCOUNT_EXISTS','Este e-mail já possui uma conta.');throw error;}
    }));
    send(res,outcome.status,outcome.body,correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return;
  }
  if (collections[url.pathname]) {
    await collection(req, res, session, correlationId, collections[url.pathname]);
    return;
  }
  if (url.pathname.startsWith("/v1/condominiums") && await condominiumOnboarding(req,res,url,session,correlationId)) return;
  if (url.pathname.startsWith("/v1/network/") && await networkWizard(req,res,url,session,correlationId)) return;
  const moduleMatch = url.pathname.match(/^\/v1\/modules\/([a-z0-9.]+)\/([a-z0-9-]+)$/);
  if (moduleMatch) {
    await moduleCollection(req, res, session, correlationId, moduleMatch[1], moduleMatch[2]);
    return;
  }
  if (key === "GET /v1/settings") {
    requireCapability(session, "settings.read");
    const result = await withTenant(session, (client) => client.query("SELECT core.effective_brand() AS brand"));
    send(res, 200, result.rows[0].brand, correlationId);
    return;
  }
  if (key === "PUT /v1/settings") {
    requireCapability(session, "settings.write");
    const body = await readJson(req);
    const organizationName = body.organizationName===null?null:text(body.organizationName, "organizationName", 120);
    const primaryColor = body.primaryColor===null?null:text(body.primaryColor, "primaryColor", 7);
    const secondaryColor = body.secondaryColor===null?null:text(body.secondaryColor, "secondaryColor", 7);
    const tertiaryColor = body.tertiaryColor===null?null:text(body.tertiaryColor, "tertiaryColor", 7);
    const logoUrl = body.logoUrl===null?null:text(body.logoUrl, "logoUrl", 2048);
    if (primaryColor!==null&&!/^#[0-9A-F]{6}$/i.test(primaryColor)) fail(400, "VALIDATION_ERROR", "cor primária inválida");
    if (secondaryColor!==null&&!/^#[0-9A-F]{6}$/i.test(secondaryColor)) fail(400, "VALIDATION_ERROR", "cor secundária inválida");
    if (tertiaryColor!==null&&!/^#[0-9A-F]{6}$/i.test(tertiaryColor)) fail(400, "VALIDATION_ERROR", "cor de ambiente inválida");
    if (logoUrl!==null&&!/^https:\/\/[^\s]+$/i.test(logoUrl)) fail(400, "VALIDATION_ERROR", "logo deve usar um endereço HTTPS válido");
    if(!Number.isSafeInteger(body.version)||body.version<1)fail(400,'VERSION_REQUIRED','Recarregue a identidade antes de salvar');
    let result;
    try{result=await withTenant(session,async client=>(await client.query('SELECT core.save_context_brand($1,$2,$3,$4,$5,$6,$7) AS brand',[organizationName,primaryColor,secondaryColor,tertiaryColor,logoUrl,body.version,correlationId])).rows[0].brand);}catch(error){throw mapHierarchyError(error);}
    send(res, 200, result, correlationId);
    return;
  }
  if (key === "GET /v1/audit") {
    requireCapability(session, "audit.read");
    const result = await withTenant(session, (client) => client.query("SELECT action,resource_type,resource_id,correlation_id,created_at FROM core.audit_log WHERE tenant_id=$1 AND context_id=$2 ORDER BY created_at DESC LIMIT 50", [session.tenantId, session.contextId]));
    send(res, 200, { items: result.rows }, correlationId);
    return;
  }
  fail(404, "NOT_FOUND", "Rota não encontrada");
}

const server = http.createServer(async (req, res) => {
  metrics.requests += 1;
  const began = Date.now();
  const supplied = req.headers["x-correlation-id"];
  const correlationId = safeUuid(supplied) ? supplied : randomUUID();
  let status = 500;
  try {
    rateLimit(`general:${clientIp(req)}`, 180, 60 * 1000);
    const url = new URL(req.url || "/", "http://localhost");
    if (!(await handlePublic(req, res, url, correlationId))) await handlePrivate(req, res, url, correlationId);
    status = res.statusCode;
  } catch (error) {
    metrics.errors += 1;
    status = Number.isInteger(error.status) ? error.status : 500;
    const code = error.code || "INTERNAL_ERROR";
    const message = status >= 500 ? "Falha interna; tente novamente" : error.message;
    if (!res.headersSent) send(res, status, { error: { code, message, correlationId } }, correlationId);
    else res.destroy();
    if (status >= 500) log({ level: "error", event: "request_failed", code, correlationId });
  } finally {
    log({ level: "info", event: "request", method: req.method, path: (req.url || "/").split("?")[0], status, durationMs: Date.now() - began, correlationId });
  }
});

server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.keepAliveTimeout = 5000;
server.maxRequestsPerSocket = 500;

server.listen(config.port, config.host, () => log({ level: "info", event: "started", host: config.host, port: config.port }));

async function shutdown(signal) {
  log({ level: "info", event: "shutdown", signal });
  server.close(async () => { await closePool().catch(() => undefined); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
