import {individualVideoHandler,individualVideoRouteAllowed,individualVideoEnabled} from './individual-video.mjs';
import {personVideoHandler,personVideoRouteAllowed} from './person-video.mjs';
const videoClientRoutes=new Set(['GET /v1/portal/me','GET /v1/auth/me','GET /v1/auth/contexts','POST /v1/auth/context','POST /v1/auth/logout','POST /v1/auth/initial-password','POST /v1/auth/person-first-access','GET /v1/account','PATCH /v1/account','GET /v1/settings','GET /v1/ui/modules']);
import {IndividualVideoStreams} from './individual-video-streams.mjs';
import {createRecorderSources} from './recorder-sources.mjs';
import {createAnalysisKeeper} from './recorder-analysis-keeper.mjs';
import {recorderAutoregisterHandler} from './recorder-autoregister.mjs';
import {consumeLocalCameraGrant} from './local-camera-grant.mjs';
import {retryWithSubstream} from "./stream-fallback.mjs";
import {streamFailureMessage} from "./stream-errors.mjs";
import {parkingTransition,incidentAlert,shouldNotifyLpr} from './alert-core.mjs';
import {storeAlert,createNotificationsHandler} from './notifications-api.mjs';
import {createAlertChannelsHandler} from './alert-channels-api.mjs';
import {voipHandler} from '../../../modules/condo-voip/runtime.mjs';
import {validateLprRegion} from './lpr-region-api.mjs';
import {validateLprSettings} from './lpr-settings.mjs';
import {validateLprEvent} from './video-lpr-event.mjs';
import {nodevoiceTurn} from './nodevoice-turn.mjs';
import {nodevoiceRouting} from './nodevoice-routing.mjs';
import {deskStore} from './nodevoice-desk-store.mjs';
import {deskHandler} from './desk-handler.mjs';
import {deskProvisioning} from './desk-provisioning.mjs';
import {contingencyHandler} from './contingency-handler.mjs';
import {nodevoiceBridge} from './nodevoice-bridge.mjs';
import {deskTargets} from './nodevoice-desk-targets.mjs';
import {nodevoiceRouteStore} from './nodevoice-route-store.mjs';
import {inspectIntelbrasCamera} from './intelbras-http.mjs';
import {openIntelbrasDoor,intelbrasAccessRequest} from './intelbras-access.mjs';
import {parseIntelbrasAccessRecords} from './intelbras-history-parser.mjs';
import {encodeAccessCursor,decodeAccessCursor} from './access-event-cursor.mjs';
import {resolveIntelbrasEventNames} from './intelbras-event-identities.mjs';
import {findHistoryEnd,readHistoryWindow,readHistoricalBatch,needsBackfillRestart} from './intelbras-history-tail.mjs';
import {syncIntelbrasPerson,intelbrasPersonId} from './intelbras-facial-runtime.mjs';
import {loginMip,openMipOutput} from './mip1000-protocol.mjs';
import intelbrasReference from './intelbras-reference.json' with {type:'json'};
import {validatePendingNetwork,parseInstallationReport} from '../../../modules/condo-network/router-identification.mjs';
import {tcpOpen,probeDiscoveryPorts,DISCOVERY_CONCURRENCY,fallbackDiscoveryProfile} from './discovery-probe.mjs';
import {saveDeviceSecret,decryptDeviceSecret} from "./device-secrets.mjs";
import http from "node:http";
import {personProfileInput,savePersonProfile,provisionPersonPortal,openPersonPassword} from './person-profile.mjs';
import {personProfileHandler} from './person-profile-http.mjs';
import {localServerSnapshot,recentServiceLogs,wireguardPeers} from './master-telemetry.mjs';
import {validateLprTelemetry,lprServerSnapshot,cameraProcessingStates} from './lpr-telemetry.mjs';
import {validateVideoRule,validateVideoIncident,validIncidentState} from './video-intelligence-rules.mjs';
import {summarizeParking} from './parking-history.mjs';
import {partnerStructureHandler,blockManagerStructureWrite} from './partner-structure.mjs';
import {personActionsHandler} from './person-actions.mjs';
import {communityOverviewHandler} from './community-overview.mjs';
import {portalHandler,allowsPortalRequest} from '../../../modules/condo-residents/portal.mjs';
import {communityManagerHandler} from '../../../modules/condo-management/community-http.mjs';
import {communityPortalHandler} from '../../../modules/condo-management/community-portal-http.mjs';
import {validateLocationRules,getLocationRules} from '../../../modules/condo-commonareas/runtime.mjs';
import {commonAreasHandler} from '../../../modules/condo-commonareas/http.mjs';
import {deliveriesHandler} from '../../../modules/condo-deliveries/deliveries.mjs';
import {communityVisitPublicHandler} from '../../../modules/condo-management/community-visit-http.mjs';
import {allowsCommunityPortalRequest} from '../../../modules/condo-management/community-portal-allowlist.mjs';
import {communityEntitlements} from '../../../modules/condo-management/community-entitlements.mjs';
import {authorizedOpeningPoint,listAuthorizedOpeningPoints,hikvisionOpenAccepted} from '../../../modules/condo-management/community-opening.mjs';
import {flatHandler,allowsFlatManagerRequest} from '../../../modules/condo-hospitality/runtime.mjs';
import {flatOperations,allowsFlatOperationsRequest} from '../../../modules/condo-hospitality/operations.mjs';
import { insertAllocatedTunnel } from './tunnel-allocation.mjs';
import {VIRTUAL_NETWORK_POOL,allocatedVirtualSubnet,transportSubnet,transportAddress,resolveDeviceAddress} from '../../../modules/condo-network/transport.mjs';
import {syncTunnelPeer} from '../../../modules/condo-network/peer-activation.mjs';
import {removeTunnelPeer} from '../../../modules/condo-network/peer-removal.mjs';
import {routerRetirementScript} from '../../../modules/condo-network/retirement.mjs';
import {removeDeviceRecord} from './device-removal.mjs';
import {retirementHandler} from './client-retirement.mjs';
async function deviceAddress(scope,device){
 const address=await withTenant(scope,client=>resolveDeviceAddress(client,scope,device.did||device.device_id||device.id));
 if(!address)fail(409,'DEVICE_ADDRESS_REQUIRED','Cadastre o endereço do equipamento antes de conectar');
 return address;
}
import {mikrotikScript,publicKeyCommand,configurationArtifacts} from '../../../modules/condo-network/provisioning.mjs';
import {refreshFacialStatus} from './facial-status.mjs';
import {coworkHandler} from '../../../modules/condo-reservations/cowork.mjs';
import {coworkBookingHandler} from '../../../modules/condo-reservations/cowork-booking.mjs';
import {platformFinanceHandler,platformFinanceWebhook} from '../../../modules/condo-finance/platform-finance.mjs';
import {accountHandler} from './account.mjs';
import {hierarchyHandler,contextInfo,mapHierarchyError} from './hierarchy.mjs';
import net from "node:net";
import { networkInterfaces, uptime, totalmem, freemem, loadavg, cpus } from "node:os";
import { validateRemoteNetwork, validateDeviceAddress, readBoundedText } from "../../../modules/condo-network/runtime.mjs";
import { requireEnabledModules, deviceCredentialInput } from "./wizard-security.mjs";
import { importDevice } from "../../../modules/condo-devices/runtime.mjs";
import { deviceProfiles, deviceProfileById, canRegisterDeviceProfile } from "./device-profiles.mjs";
import { createHash, randomUUID } from "node:crypto";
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

const videoStreams = new IndividualVideoStreams({root:process.env.NODUOS_INDIVIDUAL_VIDEO_DIR||'/opt/noduos/shared/individual-video',cookieSecure:config.cookieSecure,authorize:async p=>{try{return await withTenant(p,async c=>(await c.query(p.playback?'SELECT core.person_video_playback_allowed($1,$2) AS allowed':'SELECT core.video_stream_allowed($1,$2) AS allowed',[p.recorderId,p.sessionId])).rows[0].allowed);}catch(e){if(e.code==='42501')return false;throw e;}}});
const videoIndividual = individualVideoHandler({withTenant,readJson,send,sameOrigin,rateLimit,hashPassword,streams:videoStreams});
const personVideo = personVideoHandler({withTenant,readJson,send,sameOrigin,rateLimit,streams:videoStreams,requireCapability});
const recorderSources = createRecorderSources({withTenant,markSystem:(id,ok)=>query('SELECT core.recorder_system_mark($1,$2)',[id,ok])});
const analysisKeeper = createAnalysisKeeper({query,sources:recorderSources,log});
const recorderAutoregister = recorderAutoregisterHandler({withTenant,readJson,send,sameOrigin,rateLimit,requireCapability,enabledModules,sources:recorderSources,stopCameraViews:id=>{for(const [pid,p] of streamPreviews)if(p.deviceId===id)stopStreamPreview(pid);}});
const startedAt = Date.now();
const metrics = { requests: 0, errors: 0, loginsOk: 0, loginsDenied: 0 };
const rateBuckets = new Map();
const streamPreviews = new Map();
const lprTelemetry = new Map();
const wallStreamPreference = new Map();
const localCameraGrants = new Map();
const facialPollState = new Map();
const intelbrasHistoryEnds = new Map();
const mediaRuntime = Object.freeze({
  baseUrl: process.env.MEDIA_RUNTIME_URL || "http://127.0.0.1:1984",
  username: process.env.NODUOS_MEDIA_API_USERNAME || "",
  password: process.env.NODUOS_MEDIA_API_PASSWORD || "",
});
const execFile = promisify(execFileCallback);
const moduleCapabilities = (write) => commercialModules.flatMap((moduleId) => write ? [`${moduleId}.read`,`${moduleId}.write`] : [`${moduleId}.read`]);
const roleCapabilities = Object.freeze({
  end_user: new Set(),
  unit_manager: new Set(),
  flat_staff: new Set(),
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

function lprEvidence(value){
 if(value===undefined||value===null)return null;
 if(typeof value!=='string'||!/^[A-Za-z0-9+/=]+$/.test(value)||value.length>700000)fail(400,'VALIDATION_ERROR','Evidência de leitura inválida');
 const image=Buffer.from(value,'base64');
 if(image.length<100||image.length>500000||image[0]!==0xff||image[1]!==0xd8||image[2]!==0xff)fail(400,'VALIDATION_ERROR','Evidência JPEG inválida');
 return {image,sha:createHash('sha256').update(image).digest('hex')};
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
  const direct = req.socket.remoteAddress || "unknown";
  // The API listens only on loopback and is reached through the local Nginx
  // origin proxy. Trust the proxy-provided address only on that hop; accepting
  // it from arbitrary peers would let a caller evade rate limits and audit
  // attribution by forging a header.
  const localProxy = direct === "127.0.0.1" || direct === "::1" || direct === "::ffff:127.0.0.1";
  const forwarded = typeof req.headers["x-real-ip"] === "string" ? req.headers["x-real-ip"].trim() : "";
  return localProxy && net.isIP(forwarded) ? forwarded : direct;
}

function auditOrigin(req) {
  const agent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"].slice(0, 240) : "";
  return { ip: clientIp(req), ...(agent ? { userAgent: agent } : {}) };
}

const activeDiscoveryScans=new Set();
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
async function enrichedUser(row){const base=publicUser(row);const info=await contextInfo(withTenant,{tenantId:base.tenantId,contextId:base.contextId,userId:base.id});return {...base,organizationType:info.organizationType,capabilities:info.canProvision?[...base.capabilities,'hierarchy.read']:base.capabilities,contextKind:info.kind,parentContextId:info.parentId,canProvision:info.canProvision,initialPasswordRequired:Boolean(info.initialPasswordRequired),passwordChangeSuggested:Boolean(info.passwordChangeSuggested)};}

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
  const detail = metadata && typeof metadata === "object" && !Array.isArray(metadata) ? { ...metadata } : {};
  if (session.auditOrigin) detail._origin = session.auditOrigin;
  await client.query("INSERT INTO core.audit_log (tenant_id, context_id, user_id, action, resource_type, resource_id, correlation_id, metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)", [session.tenantId, session.contextId, session.userId, action, resourceType, resourceId, correlationId, JSON.stringify(detail)]);
}

async function idempotent(client, req, session, operation, input, execute) {
  return executeIdempotent(client, req.headers["idempotency-key"], session, operation, input, execute);
}

function routeKey(method, pathname) {
  return `${method.toUpperCase()} ${pathname}`;
}

async function issueSession(user, membership, origin = null) {
  const access = token(32);
  const refresh = token(48);
  const sessionId = randomUUID();
  const scope = { tenantId: membership.tenant_id, contextId: membership.context_id, userId: user.user_id, ...(origin ? { auditOrigin: origin } : {}) };
  await withTenant(scope, async (client) => {
    await client.query("INSERT INTO core.user_sessions (id,user_id,tenant_id,context_id,access_token_hash,refresh_token_hash,access_expires_at,refresh_expires_at) VALUES ($1,$2,$3,$4,$5,$6,now()+($7||' seconds')::interval,now()+($8||' seconds')::interval)", [sessionId, user.user_id, membership.tenant_id, membership.context_id, tokenHash(access), tokenHash(refresh), config.accessTtlSeconds, config.refreshTtlSeconds]);
    await audit(client, scope, "auth.login.succeeded", "UserSession", sessionId, randomUUID(), { role: membership.role });
  });
  return { access, refresh, expiresIn: config.accessTtlSeconds };
}

async function handlePublic(req, res, url, correlationId) {
  if(await financeWebhook(req,res,url,correlationId))return true;
  if(await flatNext.public(req,res,url,correlationId))return true;
  if(communityEnabled&&await communityVisitPublic(req,res,url,correlationId))return true;
  if(await portal.public(req,res,url,correlationId))return true;
  if(await coworkBooking.public(req,res,url,correlationId))return true;
  if(await cowork.public(req,res,url,correlationId))return true;
  if(await videoStreams.media(req,res,url,correlationId))return true;
  if(await serveStreamPreview(req,res,url,correlationId)) return true;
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
    const source = clientIp(req);
    if (!(source === "127.0.0.1" || source === "::1" || source === "::ffff:127.0.0.1")) {
      fail(404, "NOT_FOUND", "Recurso não encontrado");
    }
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
    const body = await readJson(req);
    const email = text(body.email, "email", 254).toLowerCase();
    const password = text(body.password, "password", 256);
    // Login attempts used to be counted before credentials were checked and were
    // shared by every person behind the same public IP. A browser retry or one
    // mistyped password could therefore lock out the whole location for 15 min.
    // Count only denied attempts, scoped to the attempted account and origin.
    // A correct password always clears its own temporary counter.
    const loginLimitKey = `login:${clientIp(req)}:${email}`;
    const users = await query("SELECT * FROM core.get_login_user($1)", [email]);
    if (users.rowCount !== 1 || !(await verifyPassword(password, users.rows[0].password_salt, users.rows[0].password_hash, users.rows[0].password_params))) {
      metrics.loginsDenied += 1;
      log({ level: "warn", event: "auth.login.denied", sourceIp: clientIp(req), subjectHash: tokenHash(email).slice(0, 16), correlationId });
      await new Promise((resolve) => setTimeout(resolve, 250));
      // Ten denied attempts in five minutes is enough to slow credential
      // guessing without blocking valid users or other accounts on the network.
      rateLimit(loginLimitKey, 10, 5 * 60 * 1000);
      fail(401, "LOGIN_DENIED", "Credenciais inválidas");
    }
    rateBuckets.delete(loginLimitKey);
    const memberships = await query("SELECT * FROM core.get_login_contexts($1)", [users.rows[0].user_id]);
    const requested = body.contextId;
    const membership = requested ? memberships.rows.find((item) => item.context_id === requested) : memberships.rows[0];
    if (!membership) fail(403, "CONTEXT_DENIED", "Nenhum contexto autorizado");
    const issued = await issueSession(users.rows[0], membership, auditOrigin(req));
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
    const scope = { tenantId: row.tenant_id, contextId: row.context_id, userId: row.user_id, auditOrigin: auditOrigin(req) };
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
  if(moduleId==='condo.voip')fail(404,'VOIP_DEDICATED_API','Use o cadastro de interfonia.');
  requireModuleResource(moduleId, resource);
  requireCapability(session, `${moduleId}.read`);
  const outcome = await withTenant(session, async (client) => {
    await requireEnabledModules(client,session,[moduleId]);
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
async function rtspProbe(host,port) { return new Promise((resolve)=>{let settled=false;let response="";let socket;const done=(result)=>{if(settled)return;settled=true;socket?.destroy();resolve(result);};socket=net.createConnection({host,port},()=>{socket.write("OPTIONS rtsp://"+host+":"+port+"/cam/realmonitor?channel=1&subtype=0 RTSP/1.0\r\nCSeq: 1\r\nUser-Agent: NodeOS/1.0\r\n\r\n");});socket.setTimeout(3500);socket.on("timeout",()=>done({reachable:false,detail:"Tempo esgotado ao aguardar resposta RTSP."}));socket.on("error",()=>done({reachable:false,detail:"Não foi possível alcançar a porta RTSP."}));socket.on("data",chunk=>{response+=chunk.toString("utf8");const match=response.match(/^RTSP\/\d\.\d\s+(\d{3})/m);if(match){const code=Number(match[1]);done({reachable:true,code,detail:"Servidor RTSP respondeu com código "+code+"."});}});}); }
async function httpFingerprint(host,ports) {
  for(const port of ports.filter((item)=>[80,443,8000,8080,8888].includes(item))){const scheme=port===443?"https":"http";try{const response=await fetch(`${scheme}://${host}:${port}/`,{signal:AbortSignal.timeout(1200),redirect:"error"});const body=(await readBoundedText(response)).toLowerCase();const server=(response.headers.get("server")||"").toLowerCase();const haystack=`${server} ${body}`;if(haystack.includes("hikvision")||haystack.includes("isapi"))return {vendor:"hikvision",kind:"facial",protocol:"hikvision_isapi",confidence:"high",scheme,port};if(haystack.includes("intelbras"))return {vendor:"intelbras",kind:"facial",protocol:"intelbras_http",confidence:"high",scheme,port};if(haystack.includes("routeros")||haystack.includes("mikrotik"))return {vendor:"mikrotik",kind:"router",protocol:"mikrotik_rest",confidence:"high",scheme,port};try{const onvif=await fetch(`${scheme}://${host}:${port}/onvif/device_service`,{method:"POST",signal:AbortSignal.timeout(900),redirect:"error"});await onvif.body?.cancel();if([200,400,401,403,405].includes(onvif.status))return {vendor:"onvif",kind:"camera",protocol:"onvif",confidence:"medium",scheme,port};}catch{ }return fallbackDiscoveryProfile(ports,{scheme,port});}catch{ }}
  return fallbackDiscoveryProfile(ports);
}
async function discoverSubnet(value,routerIp,tunnel=null) {
  const range=subnet(value); if(!range||range.size>512)fail(400,"DISCOVERY_SUBNET_TOO_LARGE","A varredura aceita no máximo 512 endereços");
  const hosts=[];for(let current=range.first;current<=range.last;current++){const host=ipString(current);if(host!==routerIp)hosts.push(host);if(current===0xffffffff)break;}
  const results=[];let cursor=0;async function worker(){while(cursor<hosts.length){const host=hosts[cursor++];const target=tunnel?transportAddress(tunnel,host):host;const ports=await probeDiscoveryPorts(target);if(!ports.length)continue;const profile=await httpFingerprint(target,ports);if(profile.vendor==="mikrotik")continue;results.push({ipAddress:host,openPorts:ports,vendor:profile.vendor,discoveryKind:profile.protocol||"network_candidate",recommendedName:`${profile.kind==="alarm"&&profile.vendor==="unknown"?"Possível central de alarme":profile.vendor==="unknown"?"Dispositivo":profile.vendor} ${host}`,recommendedDeviceType:profile.kind,recommendedIntegrationProtocol:profile.protocol,recommendedApiScheme:profile.scheme,recommendedApiPort:profile.port,confidence:profile.confidence});}}
  await Promise.all(Array.from({length:Math.min(DISCOVERY_CONCURRENCY,hosts.length)},()=>worker()));return results.sort((a,b)=>a.ipAddress.localeCompare(b.ipAddress,undefined,{numeric:true}));
}
function mediaAlias(deviceId) { return `cam_${String(deviceId).replace(/[^a-zA-Z0-9]/g, "")}`; }
function runtimeUrl(pathname, query = {}) { const target=new URL(pathname, mediaRuntime.baseUrl);for(const [key,value] of Object.entries(query)){if(value!==undefined&&value!==null)target.searchParams.set(key,String(value));}return target; }
function runtimeHeaders(headers) { const value=new Headers(headers); if(mediaRuntime.username&&mediaRuntime.password)value.set("authorization",`Basic ${Buffer.from(`${mediaRuntime.username}:${mediaRuntime.password}`).toString("base64")}`); return value; }
async function runtimeFetch(pathname, options = {}) { try{return await fetch(runtimeUrl(pathname,options.query),{method:options.method||"GET",headers:runtimeHeaders(options.headers),body:options.body,signal:AbortSignal.timeout(options.timeout||12000)});}catch{fail(503,"MEDIA_RUNTIME_UNAVAILABLE","O serviço de vídeo está indisponível. Tente novamente em instantes.");} }
async function recorderStreamPath(device,scope,streamPath){
 if(device.kind!=='nvr')return streamPath;
 const channel=await withTenant(scope,async c=>(await c.query('SELECT stream_channel FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3',[device.id,scope.tenantId,scope.contextId])).rows[0]?.stream_channel);
 if(!Number.isInteger(channel)||channel<1||channel>128)fail(409,'INVALID_RECORDER_CHANNEL','Configure um canal válido no gravador.');
 return streamPath.replace(/([?&]channel=)\d+(?=&|$)/,(_,prefix)=>prefix+channel);
}
async function ensureMediaSource(device,scope) { const connectionAddress=await deviceAddress(scope,device); const credentials=await decryptDeviceSecret(device.id);if(!credentials.username||!credentials.password)fail(409,"STREAM_CREDENTIALS_REQUIRED","Cadastre usuário e senha da câmera antes de abrir a prévia.");const profile=device.profile_id?deviceProfileById(device.profile_id):null;const streamPath=await recorderStreamPath(device,scope,profile?.streamPath||"cam/realmonitor?channel=1&subtype=0");const source="ffmpeg:rtsp://"+encodeURIComponent(credentials.username)+":"+encodeURIComponent(credentials.password)+"@"+connectionAddress+":"+(Number(device.api_port)||554)+"/"+streamPath+"#video=h264";const response=await runtimeFetch("/api/streams",{method:"PUT",query:{name:mediaAlias(device.id),src:source},timeout:15000});if(!response.ok){log({level:"error",event:"media_source_rejected",status:response.status,detail:(await response.text()).slice(0,300)});fail(502,"MEDIA_SOURCE_REJECTED","Não foi possível conectar o serviço de vídeo à câmera.");}return mediaAlias(device.id); }
function previewDirectory(previewId) { return path.join(process.env.STREAM_PREVIEW_DIR||"/opt/noduos/shared/stream-previews",previewId); }
function stopStreamPreview(previewId) { const preview=streamPreviews.get(previewId);if(!preview)return;clearTimeout(preview.timer);clearInterval(preview.idleTimer);if(preview.process&&!preview.process.killed)preview.process.kill("SIGTERM");streamPreviews.delete(previewId);if(preview.consumerId)void recorderSources.release(preview.consumerId);if(preview.directory)void rm(preview.directory,{recursive:true,force:true}); }
const streamFallbackPreference=new Map();
function markPreviewFailure(preview) {if(preview.failed)return;preview.failed=true;if(retryWithSubstream(preview)){streamFallbackPreference.set(preview.deviceId,Date.now()+5*60*1000);}else if(preview.sourceVariant==='substream'){streamFallbackPreference.delete(preview.deviceId);}if(preview.wallMode&&preview.substreamPath&&!preview.authRejected){if(preview.sourceVariant==='main')wallStreamPreference.set(preview.deviceId,'substream');else if(!preview.seenLive)wallStreamPreference.set(preview.deviceId,'main');}}
async function previewStatus(preview) { if(preview.directory){let bytes=0,latest=0;try{for(const name of await readdir(preview.directory)){if(!/^segment-\d+\.ts$/.test(name))continue;const file=await stat(path.join(preview.directory,name));if(file.size>0){bytes+=file.size;latest=Math.max(latest,file.mtimeMs);}}}catch{}const now=Date.now(),elapsed=Math.max(1,(now-preview.startedAt)/1000);const ready=latest>0&&now-latest<12000;if(ready&&!preview.failed)preview.seenLive=true;if(!ready&&(preview.seenLive||now-preview.startedAt>25000))markPreviewFailure(preview);return {state:preview.failed?"failed":ready?"ready":"starting",bitrateKbps:ready?Math.round(bytes*8/elapsed/1000):0,bytes,latestSegmentAt:latest||null,startedAt:preview.startedAt,expiresAt:preview.expiresAt,message:preview.failed?(preview.failureMessage||"A transmissão parou de receber imagens. Reconecte a câmera."):ready?"Recebendo vídeo ao vivo.":"Conectando à câmera…"};}const elapsed=Math.max(1,(Date.now()-preview.startedAt)/1000);const response=await runtimeFetch("/api/streams",{timeout:3000});const online=response.ok;if(online)preview.seenLive=true;return {state:online?"ready":"failed",bitrateKbps:0,bytes:0,startedAt:preview.startedAt,expiresAt:preview.expiresAt,message:online?"Recebendo vídeo pelo runtime dedicado.":"Não foi possível consultar o serviço de vídeo."}; }
async function startStreamPreview(device,{ownerUserId=null,viewerUserId=null,pointId=null,scope,wallMode=false,wallQuality="sd"}={}) {
 const channel=await recorderSources.forDevice(scope,device);
 const connectionAddress=channel?null:await deviceAddress(scope,device);
 for(const [id,preview] of streamPreviews)if(preview.expiresAt<=Date.now()||preview.failed)stopStreamPreview(id);
 if(ownerUserId)for(const [id,preview] of streamPreviews)if(preview.ownerUserId===ownerUserId)stopStreamPreview(id);
 if([...streamPreviews.values()].filter(p=>p.deviceId===device.id).length>=3)fail(429,"STREAM_CAPACITY","Esta câmera já atende o limite de prévias simultâneas. Tente novamente em instantes.");
 const credentials=channel?{}:await decryptDeviceSecret(device.id);if(!channel&&(!credentials.username||!credentials.password))fail(409,"STREAM_CREDENTIALS_REQUIRED","Cadastre usuário e senha da câmera antes de abrir a prévia.");
 if(channel)recorderSources.assertUsable(channel);
 const previewId=token(32),directory=previewDirectory(previewId);await mkdir(directory,{recursive:true,mode:0o700});
 const profile=device.profile_id?deviceProfileById(device.profile_id):null;
 const mainStreamPath=channel?"channel":await recorderStreamPath(device,scope,profile?.streamPath||"cam/realmonitor?channel=1&subtype=0");
 const substreamPath=mainStreamPath.replace(/([?&]subtype=)0(?=&|$)/,(_,prefix)=>`${prefix}1`);
 const fallbackUntil=streamFallbackPreference.get(device.id)||0;if(fallbackUntil<=Date.now())streamFallbackPreference.delete(device.id);
 const sourceVariant=!(wallMode&&wallQuality==='hd')&&substreamPath!==mainStreamPath&&((wallMode&&wallStreamPreference.get(device.id)==='substream')||fallbackUntil>Date.now())?'substream':'main';
 const streamPath=sourceVariant==='substream'?substreamPath:mainStreamPath;
 let address=channel?null:"rtsp://"+encodeURIComponent(credentials.username)+":"+encodeURIComponent(credentials.password)+"@"+connectionAddress+":"+(profile?.rtspPort||554)+"/"+streamPath;
 const output=path.join(directory,"index.m3u8");
 const durationMs=wallMode?5*60*1000:ownerUserId?120000:30*60*1000;
 if(channel){try{address=(await recorderSources.acquire(scope,channel,(wallMode&&wallQuality==="sd")?"extra":"main",{id:"preview:"+previewId,kind:"preview",ttlMs:durationMs+60000,codecs:["h264","hevc"]})).url;}catch(error){await rm(directory,{recursive:true,force:true});throw error;}}
 const preview={id:previewId,consumerId:channel?"preview:"+previewId:null,deviceId:device.id,contextId:scope.contextId,directory,process:null,startedAt:Date.now(),lastAccessAt:Date.now(),expiresAt:Date.now()+durationMs,ownerUserId,viewerUserId,pointId,wallMode,sourceVariant,substreamPath:!(wallMode&&wallQuality==='hd')&&substreamPath!==mainStreamPath?substreamPath:null,failed:false,seenLive:false,timer:null,idleTimer:null};
 const child=spawn("ffmpeg",["-nostdin","-loglevel","error","-rtsp_transport","tcp","-timeout","10000000","-i",address,"-an","-vf",(wallMode&&wallQuality==="sd")?"fps=8,scale=640:360:force_original_aspect_ratio=decrease":ownerUserId?"fps=15":"fps=15,scale=1280:720:force_original_aspect_ratio=decrease","-c:v","libx264","-threads",(wallMode&&wallQuality==="sd")?"1":"2","-preset","ultrafast","-tune","zerolatency","-crf",(wallMode&&wallQuality==="sd")?"27":"23","-maxrate",(wallMode&&wallQuality==="sd")?"650k":ownerUserId?"3500k":"2800k","-bufsize",(wallMode&&wallQuality==="sd")?"1300k":ownerUserId?"7000k":"5600k","-pix_fmt","yuv420p","-g",(wallMode&&wallQuality==="sd")?"8":"15","-sc_threshold","0","-f","hls","-hls_time","1","-hls_list_size","12","-hls_delete_threshold","8","-hls_flags","delete_segments+append_list+temp_file","-hls_segment_filename",path.join(directory,"segment-%04d.ts"),output],{stdio:["ignore","ignore","pipe"]});
 preview.process=child;
 let ffmpegError="";child.stderr.on("data",chunk=>{ffmpegError=(ffmpegError+String(chunk).replace(/rtsp:\/\/[^\s]+/gi,"rtsp://[redacted]")).slice(-1200);});
 child.once("error",()=>{if(streamPreviews.has(previewId))markPreviewFailure(preview);});
 child.once("close",(code,signal)=>{if(streamPreviews.has(previewId)&&Date.now()<preview.expiresAt){preview.authRejected=/401\s*Unauthorized|authorization failed|403\s*Forbidden/i.test(ffmpegError);if(preview.authRejected)streamFallbackPreference.delete(preview.deviceId);preview.failureMessage=streamFailureMessage(ffmpegError);markPreviewFailure(preview);log({level:"warn",event:"stream_preview_process_stopped",deviceId:device.id,sourceVariant,code,signal,detail:ffmpegError});}});
 preview.timer=setTimeout(()=>stopStreamPreview(previewId),durationMs);
 preview.idleTimer=setInterval(()=>{if(Date.now()-preview.lastAccessAt>60000)stopStreamPreview(previewId);},15000);
 setTimeout(async()=>{if(!streamPreviews.has(previewId))return;const status=await previewStatus(preview);if(!status.bytes)markPreviewFailure(preview);},25000);
 streamPreviews.set(previewId,preview);
 return {previewId,playlistUrl:"/api/v1/stream-preview/"+previewId+"/index.m3u8",statusUrl:"/api/v1/stream-preview/"+previewId+"/status",expiresAt:preview.expiresAt};
}
async function portalPreviewLive(preview){
 if(!preview||preview.expiresAt<=Date.now()||preview.failed)return false;
 const status=await previewStatus(preview);if(status.state!=='ready')return false;
 const files=(await readdir(preview.directory).catch(()=>[])).filter(name=>/^segment-\d+\.ts$/.test(name));
 if(!files.length)return false;
 const times=await Promise.all(files.map(name=>stat(path.join(preview.directory,name)).then(s=>s.mtimeMs).catch(()=>0)));
 return Date.now()-Math.max(...times)<8000;
}
function previewTicket(url) { const match=url.pathname.match(/^\/v1\/stream-preview\/([A-Za-z0-9_-]{40,})\/(index\.m3u8|status|proxy|segment-\d+\.ts)$/);return match?{id:match[1],action:match[2]}:null; }
function validRuntimePath(value) { return typeof value==="string"&&value.startsWith("/api/")&&!value.includes("//")&&!value.includes("\\\\")&&!value.includes("..")&&value.length<2048; }
function rewritePlaylist(body, previewId, sourceUrl) { return body.split(/\r?\n/).map((line)=>{if(!line||line.startsWith("#"))return line;const source=new URL(line,sourceUrl);if(!validRuntimePath(source.pathname))return line;return "/api/v1/stream-preview/"+previewId+"/proxy?path="+encodeURIComponent(source.pathname+source.search);}).join("\n"); }
async function serveStreamPreview(req,res,url,correlationId) {
  const ticket=previewTicket(url);
  if(!ticket||req.method!=="GET")return false;
  const preview=streamPreviews.get(ticket.id);
  if(!preview||preview.expiresAt<Date.now()){if(preview)stopStreamPreview(ticket.id);send(res,404,{error:{code:"STREAM_PREVIEW_EXPIRED",message:"Sessão de vídeo expirada. Abra-a novamente."}},correlationId);return true;}
  preview.lastAccessAt=Date.now();
  if(ticket.action==="status"){send(res,200,await previewStatus(preview),correlationId);return true;}
  if(preview.directory){const file=path.join(preview.directory,ticket.action);let data;for(let attempt=0;attempt<30&&!data;attempt++){try{data=await readFile(file);}catch{if(ticket.action!=="index.m3u8")break;await new Promise(resolve=>setTimeout(resolve,500));}}try{if(!data)throw new Error("stream_wait");res.writeHead(200,{"content-type":ticket.action.endsWith(".m3u8")?"application/vnd.apple.mpegurl":"video/mp2t","cache-control":"no-store","x-content-type-options":"nosniff","x-correlation-id":correlationId,"content-length":data.length});res.end(data);}catch{res.writeHead(404,{"cache-control":"no-store","x-correlation-id":correlationId});res.end();}return true;}
  let target;
  if(ticket.action==="index.m3u8")target=runtimeUrl("/api/stream.m3u8",{src:preview.alias});
  else {const requested=url.searchParams.get("path");if(!validRuntimePath(requested)){send(res,400,{error:{code:"STREAM_PROXY_PATH_INVALID",message:"Recurso de vídeo inválido."}},correlationId);return true;}target=runtimeUrl(requested);}
  let upstream;try{upstream=await fetch(target,{headers:runtimeHeaders(),signal:AbortSignal.timeout(15000)});}catch{send(res,502,{error:{code:"STREAM_UPSTREAM_UNAVAILABLE",message:"A câmera não respondeu ao streaming."}},correlationId);return true;}
  if(!upstream.ok){send(res,upstream.status,{error:{code:"STREAM_UPSTREAM_ERROR",message:"Não foi possível obter o vídeo da câmera."}},correlationId);return true;}
  const contentType=upstream.headers.get("content-type")||"application/octet-stream";
  if(contentType.includes("mpegurl")||target.pathname.endsWith(".m3u8")){const playlist=rewritePlaylist(await upstream.text(),ticket.id,target);res.writeHead(200,{"content-type":"application/vnd.apple.mpegurl; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","x-correlation-id":correlationId});res.end(playlist);return true;}
  res.writeHead(200,{"content-type":contentType,"cache-control":"no-store","x-content-type-options":"nosniff","x-correlation-id":correlationId});
  if(!upstream.body){res.end();return true;}
  for await(const chunk of upstream.body)res.write(chunk);res.end();return true;
}
function wireguardProfile() {
  return {
    interfaceName: process.env.WIREGUARD_SERVER_INTERFACE_NAME || "wg0",
    endpointHost: process.env.WIREGUARD_SERVER_ENDPOINT_HOST || "",
    endpointPort: Number(process.env.WIREGUARD_SERVER_ENDPOINT_PORT || 51820),
    serverAddress: process.env.WIREGUARD_SERVER_TUNNEL_ADDRESS || "10.66.0.1/24",
    serverPublicKey: process.env.WIREGUARD_SERVER_PUBLIC_KEY || "",
    clientPool: process.env.WIREGUARD_CLIENT_POOL || "10.66.0.0/24",
    virtualTransportEnabled:process.env.NETWORK_VIRTUAL_TRANSPORT==='1',
    virtualPool:VIRTUAL_NETWORK_POOL,
  };
}
async function wg(args) { return execFile("/usr/bin/wg",args,{timeout:5000,maxBuffer:1024*1024}); }
async function ip(args) { return execFile("/usr/sbin/ip",args,{timeout:5000,maxBuffer:1024*1024}); }
function peerRuntime(dump, publicKey) {
  const now=Math.floor(Date.now()/1000); for(const line of dump.trim().split("\n").slice(1)){const c=line.split("\t"); if(c[0]===publicKey){const handshake=Number(c[4]||0); return {peerFound:true,latestHandshakeAt:handshake?new Date(handshake*1000).toISOString():null,handshakeAgeSeconds:handshake?now-handshake:null,rxBytes:Number(c[5]||0),txBytes:Number(c[6]||0),connected:handshake>0&&now-handshake<180};}} return {peerFound:false,latestHandshakeAt:null,handshakeAgeSeconds:null,rxBytes:0,txBytes:0,connected:false};
}
function protectedNetworks() {
  return [...new Set([VIRTUAL_NETWORK_POOL,wireguardProfile().clientPool,wireguardProfile().serverAddress,
    ...Object.values(networkInterfaces()).flat().filter(item=>item?.family==="IPv4"&&!item.internal).map(item=>item.cidr)])];
}
function validationNetworks(mode){return mode==='mapped'?[VIRTUAL_NETWORK_POOL,wireguardProfile().clientPool,wireguardProfile().serverAddress]:protectedNetworks();}
function wizardNetwork(tunnel) { return validateRemoteNetwork(tunnel.remote_subnet,tunnel.router_ip,validationNetworks(tunnel.routing_mode)); }
async function enabledModules(session,...ids) { await withTenant(session,client=>requireEnabledModules(client,session,ids)); }
function videoRuleManager(session){
  if(!['owner','admin'].includes(session.role))fail(403,'VIDEO_RULES_MANAGER_REQUIRED','Somente gestores podem alterar regras de inteligência de vídeo.');
}
const LPR_GO2RTC_API=process.env.NODUOS_LPR_GO2RTC_API||'http://127.0.0.1:19841';
async function captureIncidentEvidence(session,incidentId,deviceId){
  try{
    const alias='vision_cam_'+deviceId.replaceAll('-','');
    const response=await fetch(LPR_GO2RTC_API+'/api/frame.jpeg?src='+encodeURIComponent(alias),{signal:AbortSignal.timeout(6000)});
    if(!response.ok)return;
    const image=Buffer.from(await response.arrayBuffer());
    if(image.length<100||image.length>2000000||image[0]!==0xff||image[1]!==0xd8||image[2]!==0xff)return;
    const sha256=createHash('sha256').update(image).digest('hex');
    await withTenant(session,c=>c.query("UPDATE ops.video_intelligence_incidents SET evidence_jpeg=$1,evidence_sha256=$2,evidence_expires_at=now()+interval '30 days' WHERE id=$3 AND tenant_id=$4 AND context_id=$5 AND evidence_jpeg IS NULL",[image,sha256,incidentId,session.tenantId,session.contextId]));
  }catch{}
}
async function visionSyncStatus(){
  try{
    const raw=await readFile('/var/lib/noduos-vision-status/status.json','utf8');
    const parsed=JSON.parse(raw);
    return {registered:Number(parsed.registered)||0,published:Number(parsed.published)||0,reachable:Number(parsed.reachable)||0,pending:Number(parsed.pending)||0,generatedAt:typeof parsed.generatedAt==='string'?parsed.generatedAt:null};
  }catch{return null;}
}
async function videoIntelligenceOperations(req,res,url,session,correlationId){
  const match=url.pathname.match(/^\/v1\/condominiums\/([0-9a-f-]{36})\/video-intelligence\/intelligence\/(rules|incidents|dashboard|search)(?:\/([0-9a-f-]{36}|bulk)(?:\/(acknowledge|resolve|history))?)?$/i);
  if(!match)return false;
  const [,condominiumId,resource,itemId,action]=match;
  if(!safeUuid(condominiumId)||(itemId&&itemId!=='bulk'&&!safeUuid(itemId)))fail(400,'VALIDATION_ERROR','Identificador inválido');
  requireCapability(session,'condo.devices.read');await enabledModules(session,'condo.devices');
  if(resource==='dashboard'&&req.method==='GET'){
    const [result,vision]=await Promise.all([withTenant(session,async client=>{
      const [cameras,rules,queue,recent]=await Promise.all([
        client.query("SELECT count(*)::int AS total,count(*) FILTER (WHERE status='online')::int AS online,count(*) FILTER (WHERE status<>'online')::int AS attention FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND kind='camera'",[session.tenantId,session.contextId,condominiumId]),
        client.query("SELECT count(*)::int AS total,count(*) FILTER (WHERE enabled)::int AS active FROM ops.video_intelligence_rules WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3",[session.tenantId,session.contextId,condominiumId]),
        client.query("SELECT status,count(*)::int AS total FROM ops.video_intelligence_incidents WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 GROUP BY status",[session.tenantId,session.contextId,condominiumId]),
        client.query("SELECT i.id,i.kind,i.subject_type,i.confidence,i.observed_at,i.status,COALESCE(r.severity,'medium') AS severity,d.name AS camera_name,r.name AS rule_name FROM ops.video_intelligence_incidents i LEFT JOIN ops.devices d ON d.id=i.device_id AND d.tenant_id=i.tenant_id AND d.context_id=i.context_id LEFT JOIN ops.video_intelligence_rules r ON r.id=i.rule_id AND r.tenant_id=i.tenant_id AND r.context_id=i.context_id WHERE i.tenant_id=$1 AND i.context_id=$2 AND i.condominium_id=$3 ORDER BY i.observed_at DESC LIMIT 12",[session.tenantId,session.contextId,condominiumId])
      ]);
      return {cameras:cameras.rows[0],rules:rules.rows[0],queue:queue.rows,recent:recent.rows};
    }),visionSyncStatus()]);
    send(res,200,{...result,vision},correlationId);return true;
  }
  if(resource==='search'&&req.method==='GET'&&!itemId){
    const qRaw=(url.searchParams.get('q')||'').trim();
    if(qRaw.length<2||qRaw.length>60)fail(400,'VALIDATION_ERROR','Busca precisa ter entre 2 e 60 caracteres.');
    const term='%'+qRaw.replace(/[%_\\]/g,c=>'\\'+c)+'%';
    // Busca unificada: placas (LPR), acessos/reconhecimento facial (MIP) e ocorrências de regra,
    // num único histórico por texto livre em vez de 3 telas desconectadas.
    const result=await withTenant(session,c=>c.query(
     `(SELECT 'lpr' AS source, e.id::text AS id, e.plate AS title, round(e.confidence*100)::text||'% de confiança' AS subtitle, d.name AS camera_name, e.observed_at AS occurred_at
       FROM ops.video_lpr_events e JOIN ops.devices d ON d.id=e.device_id AND d.tenant_id=e.tenant_id AND d.context_id=e.context_id
       WHERE e.tenant_id=$1 AND e.context_id=$2 AND e.condominium_id=$3 AND e.plate ILIKE $4)
      UNION ALL
      (SELECT 'access' AS source, (m.device_id::text||':'||m.event_id::text) AS id, coalesce(m.payload->>'person','Pessoa não identificada') AS title, coalesce(m.payload->>'method','') AS subtitle, d.name AS camera_name, m.occurred_at
       FROM ops.mip_access_events m JOIN ops.devices d ON d.id=m.device_id AND d.tenant_id=m.tenant_id AND d.context_id=m.context_id
       WHERE m.tenant_id=$1 AND m.context_id=$2 AND d.condominium_id=$3 AND (m.payload->>'person') ILIKE $4)
      UNION ALL
      (SELECT 'incident' AS source, i.id::text AS id, coalesce(r.name,i.kind) AS title, (CASE i.status WHEN 'new' THEN 'Novo' WHEN 'acknowledged' THEN 'Em acompanhamento' ELSE 'Resolvido' END) AS subtitle, d.name AS camera_name, i.observed_at AS occurred_at
       FROM ops.video_intelligence_incidents i LEFT JOIN ops.video_intelligence_rules r ON r.id=i.rule_id AND r.tenant_id=i.tenant_id AND r.context_id=i.context_id LEFT JOIN ops.devices d ON d.id=i.device_id AND d.tenant_id=i.tenant_id AND d.context_id=i.context_id
       WHERE i.tenant_id=$1 AND i.context_id=$2 AND i.condominium_id=$3 AND (coalesce(r.name,i.kind) ILIKE $4 OR coalesce(d.name,'') ILIKE $4))
      ORDER BY occurred_at DESC LIMIT 50`,
     [session.tenantId,session.contextId,condominiumId,term]));
    send(res,200,{items:result.rows},correlationId);return true;
  }
  if(resource==='rules'){
    if(req.method==='GET'&&itemId&&action==='history'){
      const days=Number(url.searchParams.get('days')||1);
      if(![1,7,30].includes(days))fail(400,'VALIDATION_ERROR','Período inválido');
      const now=Date.now(),start=now-days*86400000;
      const data=await withTenant(session,async c=>{
        const rules=await c.query("SELECT id,name,device_id,enabled FROM ops.video_intelligence_rules WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 AND type='parking_occupancy'",[itemId,session.tenantId,session.contextId,condominiumId]);
        if(!rules.rowCount)fail(404,'NOT_FOUND','Vaga não encontrada.');
        const readings=await c.query("(SELECT observed_at,state,revision FROM ops.parking_observations WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND rule_id=$4 AND observed_at<$5 ORDER BY observed_at DESC LIMIT 1) UNION ALL (SELECT observed_at,state,revision FROM ops.parking_observations WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND rule_id=$4 AND observed_at >= $5 AND observed_at <= $6 ORDER BY observed_at LIMIT 100000)",[session.tenantId,session.contextId,condominiumId,itemId,new Date(start),new Date(now)]);
        return {rule:rules.rows[0],...summarizeParking(readings.rows,start,now),from:new Date(start).toISOString(),to:new Date(now).toISOString()};
      });send(res,200,data,correlationId);return true;
    }
    if(req.method==='GET'&&!itemId){
      const result=await withTenant(session,c=>c.query("SELECT r.*,d.name AS camera_name FROM ops.video_intelligence_rules r JOIN ops.devices d ON d.id=r.device_id AND d.tenant_id=r.tenant_id AND d.context_id=r.context_id WHERE r.tenant_id=$1 AND r.context_id=$2 AND r.condominium_id=$3 ORDER BY r.enabled DESC,r.created_at DESC",[session.tenantId,session.contextId,condominiumId]));
      send(res,200,{items:result.rows},correlationId);return true;
    }
    videoRuleManager(session);sameOrigin(req);
    if(req.method==='POST'&&!itemId){
      const body=await readJson(req);let rule;try{rule=validateVideoRule(body)}catch(error){fail(400,'VALIDATION_ERROR',error.message)}
      const id=randomUUID();
      const result=await withTenant(session,async c=>{
        const camera=await c.query("SELECT id FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 AND kind='camera' AND NOT EXISTS(SELECT 1 FROM ops.recorder_channel_cameras m WHERE m.camera_id=ops.devices.id AND NOT m.enabled)",[rule.deviceId,session.tenantId,session.contextId,condominiumId]);
        if(!camera.rowCount)fail(404,'NOT_FOUND','Câmera não encontrada neste espaço.');
        const created=await c.query("INSERT INTO ops.video_intelligence_rules(id,tenant_id,context_id,condominium_id,device_id,type,name,enabled,severity,cooldown_seconds,schedule,configuration,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13) RETURNING *",[id,session.tenantId,session.contextId,condominiumId,rule.deviceId,rule.type,rule.name,rule.enabled,rule.severity,rule.cooldownSeconds,JSON.stringify(rule.schedule),JSON.stringify(rule.configuration),session.userId]);
        await audit(c,session,'video.rule.created','VideoIntelligenceRule',id,correlationId,{type:rule.type,deviceId:rule.deviceId,severity:rule.severity});return created.rows[0];
      });
      send(res,201,result,correlationId);return true;
    }
    if(req.method==='PUT'&&itemId){
      const body=await readJson(req);let rule;try{rule=validateVideoRule(body)}catch(error){fail(400,'VALIDATION_ERROR',error.message)}
      const result=await withTenant(session,async c=>{const camera=await c.query("SELECT id FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 AND kind='camera' AND NOT EXISTS(SELECT 1 FROM ops.recorder_channel_cameras m WHERE m.camera_id=ops.devices.id AND NOT m.enabled)",[rule.deviceId,session.tenantId,session.contextId,condominiumId]);if(!camera.rowCount)fail(404,'NOT_FOUND','Câmera não encontrada neste espaço.');const updated=await c.query("UPDATE ops.video_intelligence_rules SET device_id=$5,type=$6,name=$7,enabled=$8,severity=$9,cooldown_seconds=$10,schedule=$11::jsonb,configuration=$12::jsonb,updated_at=now() WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 RETURNING *",[itemId,session.tenantId,session.contextId,condominiumId,rule.deviceId,rule.type,rule.name,rule.enabled,rule.severity,rule.cooldownSeconds,JSON.stringify(rule.schedule),JSON.stringify(rule.configuration)]);if(!updated.rowCount)fail(404,'NOT_FOUND','Regra não encontrada.');await audit(c,session,'video.rule.updated','VideoIntelligenceRule',itemId,correlationId,{type:rule.type,enabled:rule.enabled});return updated.rows[0];});send(res,200,result,correlationId);return true;
    }
    if(req.method==='DELETE'&&itemId){
      await withTenant(session,async c=>{const deleted=await c.query('DELETE FROM ops.video_intelligence_rules WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 RETURNING id',[itemId,session.tenantId,session.contextId,condominiumId]);if(!deleted.rowCount)fail(404,'NOT_FOUND','Regra não encontrada.');await audit(c,session,'video.rule.deleted','VideoIntelligenceRule',itemId,correlationId,{});});send(res,200,{removed:true},correlationId);return true;
    }
    fail(405,'METHOD_NOT_ALLOWED','Método não permitido');
  }
  if(resource==='incidents'){
    if(req.method==='GET'&&!itemId){
      const state=url.searchParams.get('state');if(state&&!validIncidentState(state))fail(400,'VALIDATION_ERROR','Estado inválido');
      const deviceId=url.searchParams.get('deviceId');if(deviceId&&!safeUuid(deviceId))fail(400,'VALIDATION_ERROR','Câmera inválida');
      const severity=url.searchParams.get('severity');if(severity&&!['low','medium','high','critical'].includes(severity))fail(400,'VALIDATION_ERROR','Severidade inválida');
      const beforeRaw=url.searchParams.get('before');let before=null;if(beforeRaw){before=new Date(beforeRaw);if(Number.isNaN(before.getTime()))fail(400,'VALIDATION_ERROR','Cursor inválido');}
      const limit=Math.min(200,Math.max(1,Number(url.searchParams.get('limit'))||50));
      const result=await withTenant(session,c=>c.query("SELECT i.id,i.rule_id,i.device_id,i.kind,i.subject_type,i.confidence,i.observed_at,i.received_at,i.status,i.acknowledged_at,i.resolved_at,i.note,i.metadata,i.evidence_jpeg IS NOT NULL AS has_evidence,COALESCE((i.metadata->>'occurrenceCount')::int,1) AS occurrence_count,r.name AS rule_name,COALESCE(r.severity,'medium') AS severity,d.name AS camera_name FROM ops.video_intelligence_incidents i LEFT JOIN ops.video_intelligence_rules r ON r.id=i.rule_id AND r.tenant_id=i.tenant_id AND r.context_id=i.context_id LEFT JOIN ops.devices d ON d.id=i.device_id AND d.tenant_id=i.tenant_id AND d.context_id=i.context_id WHERE i.tenant_id=$1 AND i.context_id=$2 AND i.condominium_id=$3 AND ($4::text IS NULL OR i.status=$4) AND ($5::uuid IS NULL OR i.device_id=$5) AND ($6::text IS NULL OR COALESCE(r.severity,'medium')=$6) AND ($7::timestamptz IS NULL OR i.observed_at<$7) ORDER BY i.observed_at DESC LIMIT $8",[session.tenantId,session.contextId,condominiumId,state||null,deviceId||null,severity||null,before,limit]));
      const nextCursor=result.rows.length===limit?result.rows[result.rows.length-1].observed_at:null;
      send(res,200,{items:result.rows,nextCursor},correlationId);return true;
    }
    if(itemId==='bulk'&&['acknowledge','resolve'].includes(action)&&req.method==='POST'){
      if(!['owner','admin','operator'].includes(session.role))fail(403,'VIDEO_QUEUE_OPERATOR_REQUIRED','Seu perfil não pode tratar ocorrências.');
      sameOrigin(req);const body=await readJson(req);
      const ids=Array.isArray(body.ids)?[...new Set(body.ids)]:[];
      if(!ids.length||ids.length>200||ids.some(id=>typeof id!=='string'||!safeUuid(id)))fail(400,'VALIDATION_ERROR','Lista de ocorrências inválida.');
      const note=text(body.note||null,'Observação',1000,false);
      const isResolve=action==='resolve';
      const result=await withTenant(session,async c=>{const updated=await c.query(`UPDATE ops.video_intelligence_incidents SET status=$5,acknowledged_at=CASE WHEN $5 IN ('acknowledged','resolved') THEN COALESCE(acknowledged_at,now()) ELSE acknowledged_at END,acknowledged_by=CASE WHEN $5 IN ('acknowledged','resolved') THEN COALESCE(acknowledged_by,$6) ELSE acknowledged_by END,resolved_at=CASE WHEN $5='resolved' THEN now() ELSE resolved_at END,resolved_by=CASE WHEN $5='resolved' THEN $6 ELSE resolved_by END,note=COALESCE($7,note) WHERE id=ANY($1::uuid[]) AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 AND status<>'resolved' RETURNING id`,[ids,session.tenantId,session.contextId,condominiumId,isResolve?'resolved':'acknowledged',session.userId,note]);await audit(c,session,isResolve?'video.incident.bulk_resolved':'video.incident.bulk_acknowledged','VideoIntelligenceIncident',null,correlationId,{count:updated.rowCount,ids:updated.rows.map(r=>r.id)});return {updated:updated.rowCount};});
      send(res,200,result,correlationId);return true;
    }
    if(['acknowledge','resolve'].includes(action)&&req.method==='POST'&&itemId&&itemId!=='bulk'){
      if(!['owner','admin','operator'].includes(session.role))fail(403,'VIDEO_QUEUE_OPERATOR_REQUIRED','Seu perfil não pode tratar ocorrências.');
      sameOrigin(req);const body=await readJson(req);const note=text(body.note||null,'Observação',1000,false);
      const isResolve=action==='resolve';
      const result=await withTenant(session,async c=>{const updated=await c.query(`UPDATE ops.video_intelligence_incidents SET status=$5,acknowledged_at=CASE WHEN $5 IN ('acknowledged','resolved') THEN COALESCE(acknowledged_at,now()) ELSE acknowledged_at END,acknowledged_by=CASE WHEN $5 IN ('acknowledged','resolved') THEN COALESCE(acknowledged_by,$6) ELSE acknowledged_by END,resolved_at=CASE WHEN $5='resolved' THEN now() ELSE resolved_at END,resolved_by=CASE WHEN $5='resolved' THEN $6 ELSE resolved_by END,note=COALESCE($7,note) WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 AND status<>'resolved' RETURNING *`,[itemId,session.tenantId,session.contextId,condominiumId,isResolve?'resolved':'acknowledged',session.userId,note]);if(!updated.rowCount)fail(409,'INCIDENT_NOT_OPEN','Ocorrência não encontrada ou já encerrada.');await audit(c,session,isResolve?'video.incident.resolved':'video.incident.acknowledged','VideoIntelligenceIncident',itemId,correlationId,{});return updated.rows[0];});send(res,200,result,correlationId);return true;
    }
    fail(405,'METHOD_NOT_ALLOWED','Método não permitido');
  }
  return false;
}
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
  if(await videoIntelligenceOperations(req,res,url,session,correlationId))return true;
  const lprAgentManagement=url.pathname.match(/^\/v1\/condominiums\/([0-9a-f-]{36})\/video-intelligence\/agents(?:\/([0-9a-f-]{36}))?$/i);
  if(lprAgentManagement){
    const [,condominiumId,agentId]=lprAgentManagement;
    if(!safeUuid(condominiumId)||(agentId&&!safeUuid(agentId)))fail(400,'VALIDATION_ERROR','Identificador inválido');
    requireCapability(session,'condo.devices.write');await enabledModules(session,'condo.devices');
    if(req.method==='GET'&&!agentId){
      const result=await withTenant(session,c=>c.query('SELECT id,label,created_at,last_seen_at,revoked_at FROM ops.video_lpr_agents WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 ORDER BY created_at DESC LIMIT 50',[session.tenantId,session.contextId,condominiumId]));send(res,200,{items:result.rows},correlationId);return true;
    }
    if((req.method==='POST'&&!agentId)||(req.method==='DELETE'&&agentId))fail(409,'PROCESSOR_MANAGED','O processamento de vídeo é gerenciado pela plataforma.');
    if(req.method==='POST'&&!agentId){
      sameOrigin(req);rateLimit(`lpr-agent-create:${session.tenantId}:${session.contextId}`,5,60000);const body=await readJson(req);const label=text(body.label,'Nome',100);const id=randomUUID(),secret=token(48);
      await withTenant(session,async c=>{const condo=await c.query("SELECT id FROM ops.condominiums WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND status='active'",[condominiumId,session.tenantId,session.contextId]);if(!condo.rowCount)fail(404,'NOT_FOUND','Ambiente não encontrado');await c.query('INSERT INTO ops.video_lpr_agents(id,tenant_id,context_id,condominium_id,created_by,label,token_hash) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,session.tenantId,session.contextId,condominiumId,session.userId,label,tokenHash(secret)]);await audit(c,session,'video.agent.created','VideoAgent',id,correlationId,{label});});
      send(res,201,{id,label,secret},correlationId);return true;
    }
    if(req.method==='DELETE'&&agentId){
      sameOrigin(req);await withTenant(session,async c=>{const result=await c.query('UPDATE ops.video_lpr_agents SET revoked_at=COALESCE(revoked_at,now()) WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 RETURNING id',[agentId,session.tenantId,session.contextId,condominiumId]);if(!result.rowCount)fail(404,'NOT_FOUND','Conexão não encontrada');await audit(c,session,'video.agent.revoked','VideoAgent',agentId,correlationId,{});});lprTelemetry.delete(agentId);send(res,200,{revoked:true},correlationId);return true;
    }
    fail(405,'METHOD_NOT_ALLOWED','Método não permitido');
  }
  const lprEvidenceMatch=url.pathname.match(/^\/v1\/condominiums\/([0-9a-f-]{36})\/video-intelligence\/events\/([0-9a-f-]{36})\/evidence$/i);
  if(lprEvidenceMatch&&req.method==='GET'){
    const [,condominiumId,eventId]=lprEvidenceMatch;if(!safeUuid(condominiumId)||!safeUuid(eventId))fail(400,'VALIDATION_ERROR','Registro inválido');
    requireCapability(session,'condo.devices.read');await enabledModules(session,'condo.devices');
    const result=await withTenant(session,c=>c.query("SELECT encode(evidence_jpeg,'base64') AS image FROM ops.video_lpr_events WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 AND evidence_jpeg IS NOT NULL AND (evidence_expires_at IS NULL OR evidence_expires_at>now())",[eventId,session.tenantId,session.contextId,condominiumId]));
    if(!result.rowCount)fail(404,'NOT_FOUND','Evidência não encontrada');send(res,200,{dataUrl:'data:image/jpeg;base64,'+result.rows[0].image},correlationId);return true;
  }
  const incidentEvidenceMatch=url.pathname.match(/^\/v1\/condominiums\/([0-9a-f-]{36})\/video-intelligence\/intelligence\/incidents\/([0-9a-f-]{36})\/evidence$/i);
  if(incidentEvidenceMatch&&req.method==='GET'){
    const [,condominiumId,incidentId]=incidentEvidenceMatch;if(!safeUuid(condominiumId)||!safeUuid(incidentId))fail(400,'VALIDATION_ERROR','Registro inválido');
    requireCapability(session,'condo.devices.read');await enabledModules(session,'condo.devices');
    const result=await withTenant(session,c=>c.query("SELECT encode(evidence_jpeg,'base64') AS image FROM ops.video_intelligence_incidents WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 AND evidence_jpeg IS NOT NULL AND (evidence_expires_at IS NULL OR evidence_expires_at>now())",[incidentId,session.tenantId,session.contextId,condominiumId]));
    if(!result.rowCount)fail(404,'NOT_FOUND','Evidência não encontrada');send(res,200,{dataUrl:'data:image/jpeg;base64,'+result.rows[0].image},correlationId);return true;
  }
  const lprEventMatch=url.pathname.match(/^\/v1\/condominiums\/([0-9a-f-]{36})\/video-intelligence\/events$/i);
  if(lprEventMatch){
    const condominiumId=lprEventMatch[1];if(!safeUuid(condominiumId))fail(400,'VALIDATION_ERROR','Ambiente inválido');
    requireCapability(session,'condo.devices.read');await enabledModules(session,'condo.devices');
    if(req.method==='GET'){
      const result=await withTenant(session,client=>client.query("SELECT e.id,e.device_id,e.plate,e.confidence,e.observed_at,e.evidence_jpeg IS NOT NULL AS has_evidence,COALESCE(d.name,'Câmera removida') AS camera_name FROM ops.video_lpr_events e LEFT JOIN ops.devices d ON d.id=e.device_id AND d.tenant_id=e.tenant_id AND d.context_id=e.context_id WHERE e.tenant_id=$1 AND e.context_id=$2 AND e.condominium_id=$3 ORDER BY e.observed_at DESC LIMIT 100",[session.tenantId,session.contextId,condominiumId]));
      send(res,200,{items:result.rows},correlationId);return true;
    }
    if(req.method==='POST'){
      requireCapability(session,'condo.devices.write');sameOrigin(req);rateLimit(`lpr-events:${session.tenantId}:${session.contextId}`,300,60000);
      const input=await readJson(req);let event;try{event=validateLprEvent(input)}catch{fail(400,'VALIDATION_ERROR','Dados da leitura inválidos');}const evidence=lprEvidence(input.evidenceJpeg);
      const result=await withTenant(session,async client=>{
        const existing=await client.query('SELECT device_id,plate,confidence,observed_at FROM ops.video_lpr_events WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4',[event.id,session.tenantId,session.contextId,condominiumId]);
        if(existing.rowCount){const old=existing.rows[0];if(old.device_id!==event.deviceId||old.plate!==event.plate||Math.abs(old.confidence-event.confidence)>0.00001||new Date(old.observed_at).toISOString()!==event.observedAt)fail(409,'EVENT_CONFLICT','Identificador de leitura já utilizado');return {duplicate:true};}
        const camera=await client.query('SELECT 1 FROM ops.video_lpr_selection s JOIN ops.devices d ON d.id=s.device_id AND d.tenant_id=s.tenant_id AND d.context_id=s.context_id AND d.condominium_id=s.condominium_id WHERE s.tenant_id=$1 AND s.context_id=$2 AND s.condominium_id=$3 AND s.device_id=$4 AND s.selected AND d.kind=$5',[session.tenantId,session.contextId,condominiumId,event.deviceId,'camera']);
        if(!camera.rowCount)fail(409,'CAMERA_NOT_SELECTED','Câmera não está selecionada para análise');
        const inserted=await client.query("INSERT INTO ops.video_lpr_events(id,tenant_id,context_id,condominium_id,device_id,plate,confidence,observed_at,evidence_jpeg,evidence_sha256,evidence_expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN $9::bytea IS NULL THEN NULL ELSE now()+interval '30 days' END) ON CONFLICT(id) DO NOTHING RETURNING id",[event.id,session.tenantId,session.contextId,condominiumId,event.deviceId,event.plate,event.confidence,event.observedAt,evidence?.image||null,evidence?.sha||null]);
        if(!inserted.rowCount)fail(409,'EVENT_CONFLICT','Identificador de leitura já utilizado');
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[session.tenantId+':'+session.contextId+':'+event.deviceId+':'+event.plate]);
        const previous=await client.query("SELECT observed_at FROM ops.video_lpr_events WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND device_id=$4 AND plate=$5 AND id<>$6 AND observed_at<=$7 ORDER BY observed_at DESC LIMIT 1",[session.tenantId,session.contextId,condominiumId,event.deviceId,event.plate,event.id,event.observedAt]);
        if(shouldNotifyLpr(previous.rows[0]?.observed_at?new Date(previous.rows[0].observed_at).toISOString():null,event.observedAt))await storeAlert(client,session,{sourceKey:'lpr:'+event.id,type:'video.lpr',severity:'low',title:'Placa identificada',detail:event.plate,targetType:'video',targetId:event.id,condominiumId,occurredAt:event.observedAt});
        if(evidence)await audit(client,session,'video.lpr.evidence.stored','VideoLprEvent',event.id,correlationId,{deviceId:event.deviceId,bytes:evidence.image.length});
        return {duplicate:false};
      });
      try{await evaluateLprAccessAutomations({...session,condominiumId},event,correlationId);}catch(error){log({level:'error',event:'video_access_automation_evaluation_failed',correlationId,condominiumId,detail:String(error?.message||error).slice(0,240)});fail(503,'AUTOMATION_EVALUATION_FAILED','A leitura foi registrada, mas não foi possível concluir a avaliação da automação. O processador pode reenviar o evento com segurança.');}
      send(res,result.duplicate?200:201,result,correlationId);return true;
    }
    fail(405,'METHOD_NOT_ALLOWED','Método não permitido');
  }
  const lprMatch=url.pathname.match(/^\/v1\/condominiums\/([0-9a-f-]{36})\/video-intelligence(?:\/([0-9a-f-]{36}))?$/i);
  if(lprMatch){
    const [,condominiumId,deviceId]=lprMatch;
    if(!safeUuid(condominiumId)||(deviceId&&!safeUuid(deviceId)))fail(400,"VALIDATION_ERROR","Identificador inválido");
    requireCapability(session,"condo.cameras.read");await enabledModules(session,"condo.cameras","condo.devices");
    if(req.method==="GET"&&!deviceId){
      const result=await withTenant(session,async client=>{const cameras=await client.query("SELECT d.id,d.name,d.kind,d.status,d.ip_address,COALESCE(s.selected,false) AS selected,(COALESCE(s.selected,false) OR EXISTS(SELECT 1 FROM ops.video_intelligence_rules vr WHERE vr.tenant_id=d.tenant_id AND vr.context_id=d.context_id AND vr.condominium_id=d.condominium_id AND vr.device_id=d.id AND vr.enabled)) AS monitored,s.region,s.settings,(s.device_id IS NOT NULL) AS configured FROM ops.devices d LEFT JOIN ops.video_lpr_selection s ON s.tenant_id=d.tenant_id AND s.context_id=d.context_id AND s.condominium_id=d.condominium_id AND s.device_id=d.id WHERE d.tenant_id=$1 AND d.context_id=$2 AND d.condominium_id=$3 AND d.kind='camera' AND NOT EXISTS(SELECT 1 FROM ops.recorder_channel_cameras m WHERE m.camera_id=d.id AND NOT m.enabled) ORDER BY d.name",[session.tenantId,session.contextId,condominiumId]);const status=await client.query("SELECT count(*)::int AS configured,max(last_seen_at) AS last_seen_at,COALESCE(bool_or(last_seen_at>now()-interval '90 seconds'),false) AS connected,COALESCE(array_agg(id),'{}') AS agent_ids FROM ops.video_lpr_agents WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND revoked_at IS NULL",[session.tenantId,session.contextId,condominiumId]);return {cameras:cameras.rows.map(c=>({...c,feed:analysisKeeper.state(c.id)})),status:status.rows[0]};});
      const states=cameraProcessingStates(lprTelemetry,result.status.agent_ids,result.cameras.filter(camera=>camera.monitored).map(camera=>camera.id));send(res,200,{items:result.cameras.map(camera=>{const processing=camera.monitored?states[camera.id]:null;return {...camera,processingState:camera.monitored?(processing?.state||'unknown'):'inactive',processing:processing?{processedFrames:processing.processedFrames,candidates:processing.candidates,ocr:processing.ocr,confirmed:processing.confirmed,lastFrameAgeSeconds:processing.lastFrameAgeSeconds,latestCandidate:processing.latestCandidate,parking:processing.parking||[]}:null};}),engineStatus:result.status.connected?'connected':result.status.configured?'offline':'unconfigured',lastSeenAt:result.status.last_seen_at},correlationId);return true;
    }
    if(req.method==="PUT"&&deviceId){
      requireCapability(session,"condo.cameras.write");sameOrigin(req);const body=await readJson(req);if(typeof body.selected!=="boolean")fail(400,"VALIDATION_ERROR","Seleção inválida");
      const regionProvided=Object.hasOwn(body,'region');const region=regionProvided?validateLprRegion(body.region):null;const settingsProvided=Object.hasOwn(body,'settings');const settings=settingsProvided?validateLprSettings(body.settings):null;
      const result=await withTenant(session,async client=>{const found=await client.query("SELECT id FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND id=$4 AND kind='camera'",[session.tenantId,session.contextId,condominiumId,deviceId]);if(!found.rows.length)fail(404,"NOT_FOUND","Câmera não encontrada");const row=await client.query("INSERT INTO ops.video_lpr_selection(tenant_id,context_id,condominium_id,device_id,selected,updated_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(tenant_id,context_id,condominium_id,device_id) DO UPDATE SET selected=EXCLUDED.selected,updated_by=EXCLUDED.updated_by,updated_at=now() RETURNING selected",[session.tenantId,session.contextId,condominiumId,deviceId,body.selected,session.userId]);if(regionProvided)await client.query("UPDATE ops.video_lpr_selection SET region=$5::jsonb WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND device_id=$4",[session.tenantId,session.contextId,condominiumId,deviceId,JSON.stringify(region)]);if(settingsProvided)await client.query("UPDATE ops.video_lpr_selection SET settings=$5::jsonb WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND device_id=$4",[session.tenantId,session.contextId,condominiumId,deviceId,JSON.stringify(settings)]);await audit(client,session,"video.lpr.selection.changed","Device",deviceId,correlationId,{selected:body.selected,regionChanged:regionProvided,settingsChanged:settingsProvided});return {...row.rows[0],...(regionProvided?{region}:{})};});send(res,200,result,correlationId);return true;
    }
    if(req.method==="DELETE"&&deviceId){
      requireCapability(session,"condo.cameras.write");sameOrigin(req);
      const removed=await withTenant(session,async client=>{
        const result=await client.query('DELETE FROM ops.video_lpr_selection WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND device_id=$4 RETURNING device_id',[session.tenantId,session.contextId,condominiumId,deviceId]);
        if(!result.rowCount)fail(404,'NOT_FOUND','Configuração de LPR não encontrada');
        await audit(client,session,'video.lpr.configuration.deleted','Device',deviceId,correlationId,{});
        return true;
      });send(res,200,{removed},correlationId);return true;
    }
    fail(405,"METHOD_NOT_ALLOWED","Método não permitido");
  }
  const alarmMatch=url.pathname.match(/^\/v1\/condominiums\/([0-9a-f-]{36})\/alarms(?:\/([0-9a-f-]{36}))?$/i);
  if(alarmMatch){
    const [,condominiumId,deviceId]=alarmMatch;
    if(!safeUuid(condominiumId)||(deviceId&&!safeUuid(deviceId)))fail(400,"VALIDATION_ERROR","Identificador inválido");
    requireCapability(session,"condo.devices.read");await enabledModules(session,"condo.devices");
    if(req.method==='GET'&&!deviceId){
      const result=await withTenant(session,client=>client.query(`SELECT d.id,d.name,d.status,d.ip_address,d.vendor,d.device_model,d.profile_id,
        p.receiver_account,p.receiver_enabled,p.expected_model,p.connection_state,p.last_connected_at,p.last_event_at,p.last_error,
        (SELECT count(*)::int FROM ops.alarm_receiver_observations o WHERE o.tenant_id=d.tenant_id AND o.context_id=d.context_id AND o.device_id=d.id) AS observation_count
       FROM ops.devices d LEFT JOIN ops.alarm_panel_configs p ON p.device_id=d.id AND p.tenant_id=d.tenant_id AND p.context_id=d.context_id
       WHERE d.tenant_id=$1 AND d.context_id=$2 AND d.condominium_id=$3 AND d.kind='alarm' ORDER BY d.created_at DESC`,[session.tenantId,session.contextId,condominiumId]));
      send(res,200,{receiver:{host:'10.66.0.1',port:9009,protocol:'IsecNet TCP',commands:'disabled'},items:result.rows},correlationId);return true;
    }
    if(req.method==='PUT'&&deviceId){
      requireCapability(session,"condo.devices.write");sameOrigin(req);const body=await readJson(req);
      const receiverAccount=text(body.receiverAccount,'receiverAccount',4);if(!/^\d{4}$/.test(receiverAccount))fail(400,'VALIDATION_ERROR','A conta de monitoramento deve ter 4 dígitos.');
      if(typeof body.enabled!=='boolean')fail(400,'VALIDATION_ERROR','Informe se o receptor deve ficar habilitado.');
      const result=await withTenant(session,async client=>{
        const device=(await client.query('SELECT id,name,profile_id,device_model FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 AND kind=$5',[deviceId,session.tenantId,session.contextId,condominiumId,'alarm'])).rows[0];
        if(!device)fail(404,'NOT_FOUND','Central de alarme não encontrada neste espaço.');
        const profile=deviceProfileById(device.profile_id);if(profile?.protocol!=='intelbras-isecnet')fail(422,'UNSUPPORTED_DEVICE','Esta configuração é exclusiva para centrais Intelbras IsecNet.');
        const config=await client.query(`INSERT INTO ops.alarm_panel_configs(device_id,tenant_id,context_id,condominium_id,receiver_account,receiver_enabled,expected_model,expected_model_code,connection_state,created_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
          ON CONFLICT(device_id) DO UPDATE SET receiver_account=EXCLUDED.receiver_account,receiver_enabled=EXCLUDED.receiver_enabled,expected_model=EXCLUDED.expected_model,expected_model_code=EXCLUDED.expected_model_code,connection_state=CASE WHEN EXCLUDED.receiver_enabled THEN 'awaiting_panel' ELSE 'disabled' END,last_error=NULL,updated_at=now()
          RETURNING receiver_account,receiver_enabled,expected_model,connection_state,last_connected_at,last_event_at,last_error`,[deviceId,session.tenantId,session.contextId,condominiumId,receiverAccount,body.enabled,profile.model,profile.api?.modelCode||null,body.enabled?'awaiting_panel':'disabled',session.userId]);
        await audit(client,session,'alarm.receiver.configuration.changed','Device',deviceId,correlationId,{enabled:body.enabled,receiverAccount});
        return {device,config:config.rows[0]};
      });
      send(res,200,{...result,receiver:{host:'10.66.0.1',port:9009,protocol:'IsecNet TCP',commands:'disabled'}},correlationId);return true;
    }
    fail(405,'METHOD_NOT_ALLOWED','Método não permitido');
  }
  const deviceMatch=url.pathname.match(/^\/v1\/condominiums\/([0-9a-f-]{36})\/devices\/([0-9a-f-]{36})(?:\/(probe|stream-test|stream-preview|intelbras-inspect))?$/i);
  if(deviceMatch){
    const [,scopedCondominiumId,deviceId,deviceAction]=deviceMatch;if(!safeUuid(scopedCondominiumId)||!safeUuid(deviceId))fail(400,"VALIDATION_ERROR","Dispositivo inválido");
    const found=await withTenant(session,client=>client.query("SELECT id,name,kind,status,ip_address,vendor,device_model,profile_id,integration_protocol,api_scheme,api_port,credential_secret_ref FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4",[deviceId,session.tenantId,session.contextId,scopedCondominiumId]));const device=found.rows[0];if(!device)fail(404,"NOT_FOUND","Dispositivo não encontrado");
    if(deviceAction==="intelbras-inspect"&&req.method==="POST"){
     requireCapability(session,"condo.devices.read");await enabledModules(session,"condo.devices");sameOrigin(req);rateLimit(`intelbras-inspect:${session.tenantId}:${session.contextId}:${deviceId}`,3,60000);
     const profile=deviceProfileById(device.profile_id);if(!["camera","nvr"].includes(device.kind)||profile?.api?.family!=="intelbras-http")fail(422,"UNSUPPORTED_DEVICE","Escolha um perfil de câmera Intelbras com API HTTP documentada.");
     const address=await deviceAddress(session,device);const credentials=await decryptDeviceSecret(device.id);
     let result;try{result=await inspectIntelbrasCamera({address,scheme:["http","https"].includes(device.api_scheme)?device.api_scheme:"http",port:["http","https"].includes(device.api_scheme)?Number(device.api_port):profile.httpPort||80,...credentials});}catch(error){const auth=["DEVICE_AUTHENTICATION_FAILED","CREDENTIALS_REQUIRED"].includes(error.code);fail(auth?409:502,auth?"DEVICE_CREDENTIALS_REQUIRED":"DEVICE_API_UNAVAILABLE",auth?"Confira as credenciais da câmera no cadastro.":"A API HTTP não respondeu à autenticação esperada.");}
     await withTenant(session,client=>audit(client,session,"device.intelbras.inspected","Device",deviceId,correlationId,{available:result.items.filter(i=>i.state==="available").map(i=>i.id),configurationChanged:false}));
     send(res,200,result,correlationId);return true;
    }
    if(["probe","stream-test"].includes(deviceAction)&&req.method==="POST"&&device.kind==="camera"&&!device.ip_address){
     const channel=await recorderSources.forDevice(session,device);
     if(channel){
      requireCapability(session,"condo.cameras.read");sameOrigin(req);
      let reachable=false,detail="";
      try{const lease=await recorderSources.acquire(session,channel,"extra",{id:"probe:"+device.id+":"+token(6),kind:"test",ttlMs:30000,codecs:["h264","hevc"]});await recorderSources.release(lease.leaseId);reachable=true;detail="O gravador entregou vídeo deste canal.";}catch(error){detail=error?.status?error.message:"O canal não entregou vídeo.";}
      const current={...device,status:reachable?"online":"offline"};
      send(res,200,deviceAction==="probe"?current:{stream:{reachable,detail,port:0},device:current},correlationId);return true;
     }
    }
    if(deviceAction==="probe"&&req.method==="POST"){requireCapability(session,"condo.devices.read");if(device.kind==="alarm"&&deviceProfileById(device.profile_id)?.status==="catalog")fail(409,"ALARM_RECEPTOR_PENDING","A central está em homologação. IsecNet exige sessão com o receptor; testar a porta da central não valida a integração.");const reachable=await tcpOpen(await deviceAddress(session,device),Number(device.api_port)||80);const status=reachable?"online":"offline";await withTenant(session,client=>client.query("UPDATE ops.devices SET status=$1,updated_at=now() WHERE id=$2 AND tenant_id=$3 AND context_id=$4",[status,deviceId,session.tenantId,session.contextId]));send(res,200,{...device,status},correlationId);return true;}
    if(deviceAction==="stream-preview"&&req.method==="POST"){requireCapability(session,"condo.cameras.read");if(!["camera","nvr"].includes(device.kind))fail(422,"UNSUPPORTED_DEVICE","Prévia disponível apenas para câmeras e gravadores");let preview;try{preview=await startStreamPreview(device,{scope:session});}catch(error){log({level:"error",event:"stream_preview_failed",code:error?.code||"UNKNOWN",syscall:error?.syscall||null,path:error?.path||null});throw error;}await withTenant(session,client=>audit(client,session,"device.stream_preview","Device",deviceId,correlationId,{expiresAt:preview.expiresAt}));send(res,201,preview,correlationId);return true;}
    if(deviceAction==="stream-test"&&req.method==="POST"){requireCapability(session,"condo.cameras.read");if(!["camera","nvr"].includes(device.kind))fail(422,"UNSUPPORTED_DEVICE","Teste de streaming disponível apenas para câmeras e gravadores");const port=Number(device.api_port)||554;const stream=await rtspProbe(await deviceAddress(session,device),port);const status=stream.reachable?"online":"offline";await withTenant(session,client=>client.query("UPDATE ops.devices SET status=$1,updated_at=now() WHERE id=$2 AND tenant_id=$3 AND context_id=$4",[status,deviceId,session.tenantId,session.contextId]));send(res,200,{ok:true,stream:{...stream,port},device:{...device,status}},correlationId);return true;}
    if(!deviceAction&&req.method==="PATCH"){requireCapability(session,"condo.devices.write");const body=await readJson(req);const name=text(body.name,"name",120);const vendor=text(body.vendor,"vendor",60,false);const protocol=text(body.integrationProtocol,"integrationProtocol",80,false);const scheme=text(body.apiScheme,"apiScheme",8,false);if(scheme&&!(['http','https','rtsp'].includes(scheme)||(scheme==='tcp'&&((device.kind==='alarm'&&device.integration_protocol==='intelbras-isecnet')||device.integration_protocol==='intelbras-mip1000'))))fail(400,"VALIDATION_ERROR","Protocolo de acesso inválido");const port=body.apiPort===null||body.apiPort===undefined?null:Number(body.apiPort);if(port!==null&&(!Number.isInteger(port)||port<1||port>65535))fail(400,"VALIDATION_ERROR","Porta inválida");const streamChannel=body.streamChannel==null?null:Number(body.streamChannel);if(streamChannel!==null&&(!Number.isInteger(streamChannel)||streamChannel<1||streamChannel>128||device.kind!=='nvr'))fail(400,'VALIDATION_ERROR','Canal de gravador inválido.');const updated=await withTenant(session,async client=>{const result=await client.query("UPDATE ops.devices SET name=$1,vendor=$2,integration_protocol=$3,api_scheme=$4,api_port=$5,stream_channel=COALESCE($9,stream_channel),updated_at=now() WHERE id=$6 AND tenant_id=$7 AND context_id=$8 RETURNING id,name,kind,status,ip_address,vendor,device_model,profile_id,integration_protocol,api_scheme,api_port,stream_channel",[name,vendor,protocol,scheme,port,deviceId,session.tenantId,session.contextId,streamChannel]);await audit(client,session,"device.updated","Device",deviceId,correlationId,{name,vendor,protocol,scheme,port});return result.rows[0];});send(res,200,updated,correlationId);return true;}
    if(!deviceAction&&req.method==="DELETE"){requireCapability(session,"condo.devices.write");sameOrigin(req);await removeDevice(session,deviceId,correlationId);send(res,204,{},correlationId);return true;}
    fail(405,"METHOD_NOT_ALLOWED","Método não permitido");
  }
  const match=url.pathname.match(/^\/v1\/condominiums\/([0-9a-f-]{36})(?:\/(discover|devices))?$/i);if(!match)return false;if(!safeUuid(match[1]))fail(400,"VALIDATION_ERROR","Condomínio inválido");const condominiumId=match[1];const action=match[2];
  const condoResult=await withTenant(session,(client)=>client.query("SELECT * FROM ops.condominiums WHERE id=$1 AND tenant_id=$2 AND context_id=$3",[condominiumId,session.tenantId,session.contextId]));const condo=condoResult.rows[0];if(!condo)fail(404,"NOT_FOUND","Condomínio não encontrado");
  if(!action&&req.method==="GET"){send(res,200,condo,correlationId);return true;}
  if(action==="devices"&&req.method==="GET"){requireCapability(session,"condo.devices.read");await enabledModules(session,"condo.devices");const rows=await withTenant(session,(client)=>client.query("SELECT d.id,d.name,d.kind,CASE WHEN m.checked_at>now()-interval '90 seconds' THEN d.status ELSE 'warning' END AS status,d.ip_address,d.vendor,d.device_model,d.profile_id,d.integration_protocol,d.api_scheme,d.api_port,d.stream_channel,core.recorder_channel_label(d.id) AS recorder_channel,d.created_at,m.checked_at AS monitor_checked_at,m.result AS monitor_result FROM ops.devices d LEFT JOIN ops.device_monitor_state m ON m.device_id=d.id AND m.tenant_id=d.tenant_id AND m.context_id=d.context_id WHERE d.tenant_id=$1 AND d.context_id=$2 AND d.condominium_id=$3 ORDER BY d.created_at DESC",[session.tenantId,session.contextId,condominiumId]));const items=await withTenant(session,async client=>{const result=[];for(const device of rows.rows)result.push({...device,profile_status:device.profile_id?deviceProfileById(device.profile_id)?.status||null:null,connection_address:await resolveDeviceAddress(client,session,device.id)});return result;});send(res,200,{items},correlationId);return true;}
  if(action==="discover"&&req.method==="POST"){
    requireCapability(session,"condo.network.write");await enabledModules(session,"condo.network","condo.devices");const scanKey=`${session.tenantId}:${session.contextId}:${condominiumId}`;if(activeDiscoveryScans.has(scanKey))fail(409,"DISCOVERY_IN_PROGRESS","Já existe uma varredura em andamento neste espaço.");activeDiscoveryScans.add(scanKey);try{const tunnelResult=await withTenant(session,(client)=>client.query("SELECT * FROM ops.network_tunnels WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND peer_public_key IS NOT NULL ORDER BY created_at DESC LIMIT 1",[session.tenantId,session.contextId,condominiumId]));const tunnel=tunnelResult.rows[0];if(!tunnel)fail(409,"TUNNEL_REQUIRED","Adicione e ative a MikroTik deste condomínio antes da varredura");wizardNetwork(tunnel);const routes=JSON.parse((await ip(["-j","route","get",transportAddress(tunnel,tunnel.router_ip)])).stdout);if(routes[0]?.dev!==wireguardProfile().interfaceName)fail(409,"DISCOVERY_ROUTE_INVALID","A rede do condomínio não está roteada pelo túnel esperado");const runtime=peerRuntime((await wg(["show",wireguardProfile().interfaceName,"dump"])).stdout,tunnel.peer_public_key);if(!runtime.connected)fail(409,"TUNNEL_NOT_CONNECTED","O WireGuard precisa apresentar handshake recente antes da varredura");const discovered=await discoverSubnet(tunnel.remote_subnet,tunnel.router_ip,tunnel);const registered=await withTenant(session,(client)=>client.query("SELECT ip_address FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3",[session.tenantId,session.contextId,condominiumId]));const known=new Set(registered.rows.map((row)=>row.ip_address));const items=discovered.filter((item)=>!known.has(item.ipAddress));await withTenant(session,(client)=>audit(client,session,"network.discovery.completed","Condominium",condominiumId,correlationId,{count:items.length,subnet:tunnel.remote_subnet}));send(res,200,{condominiumId,subnet:tunnel.remote_subnet,count:items.length,items},correlationId);return true;}finally{activeDiscoveryScans.delete(scanKey);}
  }
  if(action==="devices"&&req.method==="POST"){
    requireCapability(session,"condo.devices.write");await enabledModules(session,"condo.devices","condo.network");if(!safeIdempotencyKey(req.headers["idempotency-key"]))fail(400,"IDEMPOTENCY_KEY_REQUIRED","Idempotency-Key válido é obrigatório");const body=await readJson(req);const profileId=text(body.profileId,"profileId",120,false);const profile=profileId?deviceProfileById(profileId):null;if(profileId&&!profile)fail(400,"DEVICE_PROFILE_UNKNOWN","Perfil de equipamento não reconhecido");if(profile&&!canRegisterDeviceProfile(profile))fail(409,"DEVICE_PROFILE_NOT_READY","Este perfil ainda está em homologação");const tunnelResult=await withTenant(session,(client)=>client.query("SELECT remote_subnet,router_ip FROM ops.network_tunnels WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 ORDER BY created_at DESC LIMIT 1",[session.tenantId,session.contextId,condominiumId]));const tunnel=tunnelResult.rows[0];if(!tunnel)fail(409,"TUNNEL_REQUIRED","Cadastre a rede do condomínio antes de importar");const range=wizardNetwork(tunnel);const ipAddress=text(body.ipAddress,"ipAddress",15);validateDeviceAddress(ipAddress,range,tunnel.router_ip);const name=text(body.name,"name",120);const kind=profile?profile.kind:text(body.kind,"kind",60);const vendor=profile?profile.manufacturer:text(body.vendor,"vendor",60,false);const model=profile?profile.model:text(body.model,"model",120,false);const protocol=profile?profile.protocol:text(body.integrationProtocol,"integrationProtocol",80,false);const scheme=profile?profile.scheme:text(body.apiScheme,"apiScheme",8,false);if(scheme&&!(['http','https','rtsp'].includes(scheme)||(scheme==='tcp'&&((profile?.kind==='alarm'&&profile?.protocol==='intelbras-isecnet')||profile?.protocol==='intelbras-mip1000'))))fail(400,"VALIDATION_ERROR","Protocolo de acesso inválido");const port=profile?profile.port:(body.apiPort===null||body.apiPort===undefined?null:Number(body.apiPort));if(port!==null&&(!Number.isInteger(port)||port<1||port>65535))fail(400,"VALIDATION_ERROR","Porta inválida");const {username,password,credentialFingerprint}=deviceCredentialInput(body,process.env.DEVICE_SECRET_KEY);if(['intelbras-mip1000','intelbras-biot-cgi'].includes(protocol)&&(!username||!password))fail(400,'DEVICE_CREDENTIAL_INVALID','Informe o usuário e a senha do equipamento Intelbras.');if(protocol==='intelbras-mip1000'&&(!/^[0-9]{1,6}$/.test(password)||username.length>10))fail(400,'DEVICE_CREDENTIAL_INVALID','No MIP use login de até 10 caracteres e senha numérica de até 6 dígitos.');const command={condominiumId,ipAddress,name,kind,vendor,model,profileId,protocol,scheme,port,credentialFingerprint};const result=await withTenant(session,async(client)=>idempotent(client,req,session,"condo.devices.import",command,()=>importDevice(client,session,command,{saveSecret:(id)=>saveDeviceSecret(id,username,password),audit:(id,metadata)=>audit(client,session,"device.imported","Device",id,correlationId,metadata)})));let preview=null;let previewError=null;if(body.startPreview!==false&&["camera","nvr"].includes(kind)&&scheme==="rtsp"&&password){try{preview=await startStreamPreview(result.body,{scope:session});}catch(error){previewError=error?.message||"Não foi possível iniciar a prévia.";}}send(res,result.status,{...result.body,profile_status:profile?.status||null,preview,previewError},correlationId,result.replayed?{"idempotency-replayed":"true"}:{});return true;
  }
  fail(405,"METHOD_NOT_ALLOWED","Método não permitido");
}
async function networkWizard(req,res,url,session,correlationId) {
  requireCapability(session,"condo.network.read"); await enabledModules(session,"condo.network"); const profile=wireguardProfile();
  const removal=url.pathname.match(/^\/v1\/network\/tunnels\/([0-9a-f-]{36})$/i);
  if(removal&&req.method==='DELETE'){
    requireCapability(session,'condo.network.write');sameOrigin(req);
    if(!safeIdempotencyKey(req.headers['idempotency-key']))fail(400,'IDEMPOTENCY_KEY_REQUIRED','Identifique a operação.');
    const result=await removeTunnel(session,removal[1],correlationId);send(res,200,result,correlationId);return true;
  }
  if(url.pathname==="/v1/network/profile"&&req.method==="GET"){send(res,200,{...profile,ready:Boolean(profile.endpointHost&&profile.serverPublicKey)},correlationId);return true;}
  if(url.pathname==="/v1/network/tunnels"&&req.method==="GET"){
    const condominiumId=url.searchParams.get("condominiumId");if(condominiumId&&!safeUuid(condominiumId))fail(400,"VALIDATION_ERROR","Condomínio inválido");
    const result=await withTenant(session,(client)=>client.query("SELECT t.id,t.condominium_id,c.name AS condominium_name,t.name,t.interface_name,t.client_tunnel_address,t.remote_subnet,t.router_ip,t.router_ip_auto,t.routing_mode,t.virtual_subnet,t.peer_public_key,t.status,t.last_handshake_at,t.last_error,t.created_at FROM ops.network_tunnels t JOIN ops.condominiums c ON c.id=t.condominium_id AND c.tenant_id=t.tenant_id AND c.context_id=t.context_id WHERE t.tenant_id=$1 AND t.context_id=$2 AND ($3::uuid IS NULL OR t.condominium_id=$3) ORDER BY t.created_at DESC",[session.tenantId,session.contextId,condominiumId||null]));
    send(res,200,{items:result.rows.map((row)=>({...row,mikrotikScript:mikrotikScript(row,profile),publicKeyCommand:publicKeyCommand(row),configuration:configurationArtifacts(row,profile)}))},correlationId);return true;
  }
  if(url.pathname==="/v1/network/tunnels"&&req.method==="POST"){
    requireCapability(session,"condo.network.write"); const body=await readJson(req); const condominiumId=text(body.condominiumId,"condominiumId",36);if(!safeUuid(condominiumId))fail(400,"VALIDATION_ERROR","Condomínio inválido"); const name=text(body.name,"name",120); const remoteSubnet=text(body.remoteSubnet,"remoteSubnet",32); const routerIp=body.routerIp==null||body.routerIp===''?null:text(body.routerIp,"routerIp",15); const interfaceName=text(body.interfaceName||"wg-nodeos","interfaceName",32);
    const routingMode=profile.virtualTransportEnabled?'mapped':'legacy';
    validatePendingNetwork(remoteSubnet,routerIp,validationNetworks(routingMode));
    if(!cidr(remoteSubnet)||(routerIp!==null&&!ipv4(routerIp))||!/^wg-[A-Za-z0-9_.-]{1,28}$/.test(interfaceName)) fail(400,"VALIDATION_ERROR","Dados de rede inválidos");
    const created=await withTenant(session,async(client)=>idempotent(client,req,session,"condo.network.tunnel.create",{ condominiumId, name, remoteSubnet, routerIp, interfaceName },async()=>{
      // Serialize creation for this installation; other customers remain independent.
      const condo=await client.query("SELECT id FROM ops.condominiums WHERE id=$1 AND tenant_id=$2 AND context_id=$3 FOR UPDATE",[condominiumId,session.tenantId,session.contextId]);
      if(!condo.rowCount)fail(404,"NOT_FOUND","Condomínio não encontrado");
      const existing=await client.query("SELECT id FROM ops.network_tunnels WHERE condominium_id=$1 AND status IN ('prepared','active','connected')",[condominiumId]);
      if(existing.rowCount)fail(409,"TUNNEL_ALREADY_EXISTS","Este condomínio já possui uma MikroTik em implantação");
      const id=randomUUID();
      const row=await insertAllocatedTunnel(client,{id,tenantId:session.tenantId,contextId:session.contextId,condominiumId,name,interfaceName,remoteSubnet,routerIp,userId:session.user.id,routingMode});
      if(!row)fail(409,"POOL_EXHAUSTED","Pool WireGuard esgotado");
      await audit(client,session,"network.tunnel.created","WireGuardTunnel",id,correlationId,{condominiumId,remoteSubnet});
      return {status:201,body:{...row,mikrotikScript:mikrotikScript(row,profile),publicKeyCommand:publicKeyCommand(row),configuration:configurationArtifacts(row,profile)}};
    })); send(res,created.status,created.body,correlationId);return true;
  }
  const match=url.pathname.match(/^\/v1\/network\/tunnels\/([0-9a-f-]{36})\/(activate|status|transport-plan)$/i); if(!match)return false;
  const [_,id,action]=match;
  const tunnelResult=await withTenant(session,(client)=>client.query("SELECT * FROM ops.network_tunnels WHERE id=$1 AND tenant_id=$2 AND context_id=$3",[id,session.tenantId,session.contextId])); const tunnel=tunnelResult.rows[0]; if(!tunnel)fail(404,"NOT_FOUND","Túnel não encontrado");
  if(action==='transport-plan'&&req.method==='GET'){
    const candidate={...tunnel,routing_mode:'mapped',virtual_subnet:allocatedVirtualSubnet(tunnel.client_tunnel_address,tunnel.remote_subnet)};
    send(res,200,{currentMode:tunnel.routing_mode,candidateSubnet:candidate.virtual_subnet,
      applied:false,requiresRouterValidation:true,mikrotikScript:mikrotikScript(candidate,profile),
      configuration:configurationArtifacts(candidate,profile)},correlationId);return true;
  }
  if(action==="activate"&&req.method==="POST"){
    requireCapability(session,"condo.network.write"); const body=await readJson(req); const {publicKey,routerIp}=parseInstallationReport(tunnel,body); validateRemoteNetwork(tunnel.remote_subnet,routerIp,validationNetworks(tunnel.routing_mode));
    let runtimeChange;
    try{
      const runtime=await withTenant(session,async client=>{
        await client.query('SELECT pg_advisory_xact_lock(19801017)');
        const fresh=(await client.query('SELECT * FROM ops.network_tunnels WHERE id=$1 AND tenant_id=$2 AND context_id=$3 FOR UPDATE',[id,session.tenantId,session.contextId])).rows[0];
        if(!fresh)fail(404,'NOT_FOUND','Túnel não encontrado');
        // Unique key constraint is checked before touching kernel state.
        await client.query("UPDATE ops.network_tunnels SET peer_public_key=$1,router_ip=$3,status='active',last_error=NULL,updated_at=now() WHERE id=$2",[publicKey,id,routerIp]);
        runtimeChange=await syncTunnelPeer({tunnel:{...fresh,router_ip:routerIp},publicKey,interfaceName:profile.interfaceName,wg,ip});
        return peerRuntime((await wg(['show',profile.interfaceName,'dump'])).stdout,publicKey);
      });
      send(res,200,{status:'active',routerIp,runtime},correlationId);
    }catch(error){
      if(runtimeChange)try{await runtimeChange.rollback();}catch{fail(502,'WIREGUARD_ROLLBACK_FAILED','Confira a restauração do túnel antes de continuar');}
      if(error.status)throw error;
      if(error.code==='23505')fail(409,'TUNNEL_PEER_CONFLICT','Chave já associada a outro túnel');
      fail(502,'WIREGUARD_SYNC_FAILED','Não foi possível sincronizar o peer; configuração anterior preservada');
    }return true;
  }
  if(action==="status"&&req.method==="GET"){
    const runtime=tunnel.peer_public_key?peerRuntime((await wg(["show",profile.interfaceName,"dump"])).stdout,tunnel.peer_public_key):peerRuntime("",""); if(runtime.latestHandshakeAt)await withTenant(session,(client)=>client.query("UPDATE ops.network_tunnels SET last_handshake_at=$1,status=$2,updated_at=now() WHERE id=$3",[runtime.latestHandshakeAt,runtime.connected?"connected":"active",id]));send(res,200,{...tunnel,runtime},correlationId);return true;
  }
  fail(405,"METHOD_NOT_ALLOWED","Método não permitido");
}

const handleHierarchy=hierarchyHandler({withTenant,readJson,send,fail,idempotent,commercialModules,hashPassword});
const handleRetirement=retirementHandler({query,withTenant,readJson,send,fail,sameOrigin,safeIdempotencyKey,syncPersonAccess,removeDevice,removeTunnel,routerCleanup:t=>routerRetirementScript(t,wireguardProfile()),stopContextMedia});

function stopContextMedia(contextId){for(const [id,p] of streamPreviews)if(p.contextId===contextId)stopStreamPreview(id);}
async function removeDeviceMedia(device){
 for(const [id,p] of streamPreviews)if(p.deviceId===device.id)stopStreamPreview(id);
 if(!['camera','nvr'].includes(device.kind))return;
 for(const alias of [mediaAlias(device.id),'vision_cam_'+device.id.replaceAll('-','')]){
  const response=await runtimeFetch('/api/streams',{method:'DELETE',query:{src:alias},timeout:3000});
  if(!response.ok&&response.status!==404)fail(502,'MEDIA_REMOVAL_PENDING','O serviço de vídeo ainda não confirmou a remoção. Tente novamente.');
 }
}

async function removeDevice(scope,id,correlationId){
 const removed=await withTenant(scope,async client=>{const row=await removeDeviceRecord(client,scope,id,removeDeviceMedia);if(row)await audit(client,scope,'device.deleted','Device',id,correlationId,{name:row.name,facialRevocationConfirmed:true});return row;});
 if(removed?.credential_secret_ref)try{await unlink(path.join(process.env.DEVICE_SECRET_DIR||'/opt/noduos/shared/secrets/device-credentials',id+'.json'));}catch(error){if(error.code!=='ENOENT')throw error;}
}
async function removeTunnel(scope,id,correlationId){
 let runtimeChange;
 try{return await withTenant(scope,async client=>{
  await client.query('SELECT pg_advisory_xact_lock(19801017)');
  const tunnel=(await client.query('SELECT * FROM ops.network_tunnels WHERE id=$1 AND tenant_id=$2 AND context_id=$3 FOR UPDATE',[id,scope.tenantId,scope.contextId])).rows[0];
  if(!tunnel)return {deleted:true,routerCleanup:null};
  const devices=await client.query('SELECT 1 FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 LIMIT 1',[scope.tenantId,scope.contextId,tunnel.condominium_id]);
  if(devices.rowCount)fail(409,'TUNNEL_HAS_DEVICES','Remova os equipamentos deste túnel antes de excluir a conexão.');
  runtimeChange=await removeTunnelPeer({tunnel,interfaceName:wireguardProfile().interfaceName,wg,ip});
  await client.query('DELETE FROM ops.network_tunnels WHERE id=$1 AND tenant_id=$2 AND context_id=$3',[id,scope.tenantId,scope.contextId]);
  await audit(client,scope,'network.tunnel.deleted','WireGuardTunnel',id,correlationId,{peerRemoved:true,historyPreserved:true});
  return {deleted:true,routerCleanup:routerRetirementScript(tunnel,wireguardProfile())};
 });}catch(error){if(runtimeChange)try{await runtimeChange.rollback();}catch{fail(502,'WIREGUARD_ROLLBACK_FAILED','Confira a restauração do túnel antes de continuar.');}throw error;}
}

function normalizeCpf(value){if(value===undefined||value===null||value==='')return null;const cpf=String(value).replace(/\D/g,'');if(!/^\d{11}$/.test(cpf))fail(400,'VALIDATION_ERROR','CPF deve conter 11 d�gitos');return cpf;}
function personExternalReference(){return 'N'+randomUUID().replace(/-/g,'').slice(0,31);}
function facialDeviceIds(value){if(!Array.isArray(value)||value.some(item=>!safeUuid(item)))fail(400,'VALIDATION_ERROR','Selecione dispositivos faciais v�lidos');return [...new Set(value)];}
async function normalizeFacialPhoto(input){for(const quality of [3,5,8,12]){const output=await new Promise((resolve,reject)=>{const child=spawn('ffmpeg',['-hide_banner','-loglevel','error','-i','pipe:0','-vf',"scale=w='min(960,iw)':h='min(960,ih)':force_original_aspect_ratio=decrease",'-frames:v','1','-q:v',String(quality),'-f','image2pipe','-vcodec','mjpeg','pipe:1'],{stdio:['pipe','pipe','ignore']});const parts=[];let size=0;const timer=setTimeout(()=>{child.kill();reject(new Error('Photo conversion timeout'));},10000);child.stdout.on('data',chunk=>{size+=chunk.length;if(size>1048576){child.kill();reject(new Error('Photo output too large'));}else parts.push(chunk);});child.on('error',reject);child.on('close',code=>{clearTimeout(timer);code===0?resolve(Buffer.concat(parts)):reject(new Error('Invalid photo'));});child.stdin.on('error',()=>{});child.stdin.end(input);});if(output.length>0&&output.length<=190*1024)return output;}fail(400,'PHOTO_TOO_LARGE','Nao foi possivel reduzir a foto para o facial');}
async function storePersonPhoto(personId,value){if(value===undefined||value===null||value==='')return null;if(typeof value!=='string'||!value.startsWith('data:image/jpeg;base64,'))fail(400,'VALIDATION_ERROR','A foto deve ser JPEG');const encoded=value.slice('data:image/jpeg;base64,'.length);if(!/^[A-Za-z0-9+/=]+$/.test(encoded))fail(400,'VALIDATION_ERROR','Foto inv�lida');const photo=Buffer.from(encoded,'base64');if(photo.length<1024||photo.length>700*1024||photo[0]!==0xff||photo[1]!==0xd8)fail(400,'VALIDATION_ERROR','Use uma foto JPEG de at� 700 KB');const directory=process.env.PERSON_PHOTO_DIR||'/opt/noduos/shared/person-photos';await mkdir(directory,{recursive:true,mode:0o700});const file=path.join(directory,personId+'.jpg');await writeFile(file,await normalizeFacialPhoto(photo),{mode:0o600,flag:'wx'});return 'person-photo:'+personId;}
async function listPeople(session){return withTenant(session,async client=>{const rows=await client.query(`SELECT p.id,p.name,p.email,p.status,p.contact,p.cpf,p.photo_ref IS NOT NULL AS has_photo,p.external_reference,p.created_at,core.person_profile_summary(p.id) AS profile,COALESCE(jsonb_agg(jsonb_build_object('deviceId',a.device_id,'externalId',a.external_person_id,'status',a.sync_status,'message',a.sync_message,'enabled',a.desired_enabled) ORDER BY a.created_at) FILTER (WHERE a.id IS NOT NULL),'[]'::jsonb) AS access FROM ops.people p LEFT JOIN ops.person_device_access a ON a.person_id=p.id AND a.tenant_id=p.tenant_id AND a.context_id=p.context_id WHERE p.tenant_id=$1 AND p.context_id=$2 GROUP BY p.id ORDER BY p.created_at DESC LIMIT 200`,[session.tenantId,session.contextId]);return rows.rows;});}
async function personPasswordHandler(req,res,url,session,correlationId){
 const match=/^\/v1\/people\/([0-9a-f-]{36})\/password$/i.exec(url.pathname);
 if(!match)return false;
 if(req.method!=='PUT')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
 requireCapability(session,'people.write');
 if(!['owner','admin'].includes(session.role)||session.user.contextKind!=='organization')fail(403,'PERSON_PASSWORD_DENIED','Somente o gestor pode redefinir a senha desta pessoa.');
 sameOrigin(req);
 if(!safeIdempotencyKey(req.headers['idempotency-key']))fail(400,'IDEMPOTENCY_KEY_REQUIRED','Chave da operação obrigatória.');
 const body=await readJson(req);
 if(body?.password!==body?.confirmation)fail(400,'PASSWORD_CONFIRMATION','As senhas não coincidem.');
 const credential=await hashPassword(body?.password);
 let outcome;
 try{
  outcome=await withTenant(session,c=>idempotent(c,req,session,'person.password.reset',{personId:match[1],passwordFingerprint:tokenHash(body.password)},async()=>{
   await c.query('SELECT core.reset_person_portal_password($1,$2,$3,$4::jsonb,$5)',[match[1],credential.salt,credential.hash,JSON.stringify(credential.params),correlationId]);
   return {status:200,body:{reset:true,sessionsRevoked:true}};
  }));
 }catch(error){
  if(error.code==='P0002')fail(404,'PERSON_PORTAL_NOT_FOUND','Pessoa ou conta de acesso não encontrada neste ambiente.');
  if(error.code==='23514'&&error.message?.includes('Shared account'))fail(409,'PERSON_PASSWORD_SHARED_ACCOUNT','Esta conta também acessa outro ambiente ou possui outro papel. A senha deve ser alterada pelo próprio titular.');
  throw error;
 }
 send(res,outcome.status,outcome.body,correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});
 return true;
}
async function personOpeningPermissionsHandler(req,res,url,session,correlationId){
 const match=/^\/v1\/people\/([0-9a-f-]{36})\/remote-openings$/i.exec(url.pathname);
 if(!match)return false;
 requireCapability(session,req.method==='GET'?'people.read':'people.write');
 if(!['owner','admin'].includes(session.role)||session.user.contextKind!=='organization')fail(403,'PERSON_OPENING_DENIED','Somente o gestor pode configurar a abertura remota de uma pessoa.');
 const personId=match[1];
 if(!['GET','PUT'].includes(req.method))fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
 if(req.method==='PUT'){
  sameOrigin(req);
  if(!safeIdempotencyKey(req.headers['idempotency-key']))fail(400,'IDEMPOTENCY_KEY_REQUIRED','Chave da operação obrigatória.');
  const body=await readJson(req),pointIds=body?.pointIds;
  if(!Array.isArray(pointIds)||pointIds.length>100||pointIds.some(id=>!safeUuid(id))||new Set(pointIds).size!==pointIds.length)fail(400,'VALIDATION_ERROR','Seleção de portas inválida.');
  const outcome=await withTenant(session,c=>idempotent(c,req,session,'person.remote_openings.update',{personId,pointIds},async()=>{
   const person=(await c.query('SELECT id FROM ops.people WHERE id=$1 AND tenant_id=$2 AND context_id=$3 FOR UPDATE',[personId,session.tenantId,session.contextId])).rows[0];
   if(!person)fail(404,'NOT_FOUND','Pessoa não encontrada neste ambiente.');
   const points=(await c.query("SELECT id FROM community.access_points WHERE tenant_id=$1 AND context_id=$2 AND status='active' AND opening_enabled=true AND device_id IS NOT NULL AND camera_device_id IS NOT NULL ORDER BY id",[session.tenantId,session.contextId])).rows.map(row=>row.id);
   if(pointIds.some(id=>!points.includes(id)))fail(400,'VALIDATION_ERROR','Uma das portas não está pronta neste ambiente.');
   for(const id of points)await c.query(`INSERT INTO community.person_opening_permissions(tenant_id,context_id,person_id,access_point_id,enabled) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(tenant_id,context_id,person_id,access_point_id) DO UPDATE SET enabled=EXCLUDED.enabled,updated_at=now()`,[session.tenantId,session.contextId,personId,id,pointIds.includes(id)]);
   await audit(c,session,'person.remote_openings.updated','Person',personId,correlationId,{allowedCount:pointIds.length,configuredCount:points.length});
   return {status:200,body:{saved:true}};
  }));
  send(res,outcome.status,outcome.body,correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return true;
 }
 const items=await withTenant(session,async c=>{
  const person=(await c.query('SELECT id FROM ops.people WHERE id=$1 AND tenant_id=$2 AND context_id=$3',[personId,session.tenantId,session.contextId])).rows[0];
  if(!person)fail(404,'NOT_FOUND','Pessoa não encontrada neste ambiente.');
  return (await c.query(`SELECT p.id,p.name,controller.name AS "controllerName",camera.name AS "cameraName",coalesce(g.enabled,false) AS enabled
   FROM community.access_points p JOIN ops.devices controller ON controller.id=p.device_id AND controller.tenant_id=p.tenant_id AND controller.context_id=p.context_id
   JOIN ops.devices camera ON camera.id=p.camera_device_id AND camera.tenant_id=p.tenant_id AND camera.context_id=p.context_id
   LEFT JOIN community.person_opening_permissions g ON g.access_point_id=p.id AND g.person_id=$3 AND g.tenant_id=p.tenant_id AND g.context_id=p.context_id
   WHERE p.tenant_id=$1 AND p.context_id=$2 AND p.status='active' AND p.opening_enabled=true ORDER BY p.name,p.id LIMIT 100`,[session.tenantId,session.contextId,personId])).rows;
 });
 send(res,200,{items},correlationId);return true;
}
async function peopleHandler(req,res,url,session,correlationId){const match=url.pathname.match(/^\/v1\/people(?:\/([0-9a-f-]{36}))?$/);if(!match)return false;requireCapability(session,req.method==='GET'?'people.read':'people.write');if(req.method==='GET'){send(res,200,{items:await listPeople(session)},correlationId);return true;}if(req.method==='DELETE'&&match[1]){await deletePerson(req,res,session,match[1],correlationId);return true;}if(!['POST','PATCH'].includes(req.method))fail(405,'METHOD_NOT_ALLOWED','M�todo n�o permitido');if(!safeIdempotencyKey(req.headers['idempotency-key']))fail(400,'IDEMPOTENCY_KEY_REQUIRED','Idempotency-Key v�lido � obrigat�rio');const body=await readJson(req);const profile=personProfileInput(body.profile);if(profile){sameOrigin(req);if(!['owner','admin'].includes(session.role)||session.user.contextKind!=='organization')fail(403,'PERSON_PROFILE_DENIED','Somente o gestor pode configurar vínculos.');}const name=text(body.name,'Nome',120);const email=text(body.email,'E-mail',254,false)?.toLowerCase()||null;if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'VALIDATION_ERROR','E-mail inv�lido');const contact=text(body.contact,'Contato',80,false);const cpf=normalizeCpf(body.cpf);const deviceIds=facialDeviceIds(body.deviceIds||[]);if(profile?.kind==='dvr_client'&&deviceIds.length)fail(400,'VALIDATION_ERROR','Cliente DVR/NVR não recebe acesso facial.');if(profile&&!email)fail(400,'PERSON_EMAIL_REQUIRED','Informe o e-mail para criar o acesso ao portal.');const id=match[1]||randomUUID();const outcome=await withTenant(session,client=>idempotent(client,req,session,match[1]?'person.profile.update':'person.profile.create',{id:match[1]||null,name,email,contact,cpf,deviceIds,profile,photoFingerprint:body.photoBase64?tokenHash(body.photoBase64):null},async()=>{if(match[1]){const exists=await client.query('SELECT id,photo_ref,external_reference,valid_until FROM ops.people WHERE id=$1 AND tenant_id=$2 AND context_id=$3 FOR UPDATE',[id,session.tenantId,session.contextId]);if(!exists.rowCount)fail(404,'NOT_FOUND','Pessoa n�o encontrada');let photoRef=exists.rows[0].photo_ref;if(body.photoBase64){if(photoRef)await unlink(path.join(process.env.PERSON_PHOTO_DIR||'/opt/noduos/shared/person-photos',id+'.jpg')).catch(()=>{});photoRef=await storePersonPhoto(id,body.photoBase64);}await client.query('UPDATE ops.people SET name=$1,email=$2,contact=$3,cpf=$4,photo_ref=$5 WHERE id=$6 AND tenant_id=$7 AND context_id=$8',[name,email,contact,cpf,photoRef,id,session.tenantId,session.contextId]);await client.query('UPDATE ops.person_device_access SET desired_enabled=false,sync_status=\'pending\',updated_at=now() WHERE person_id=$1 AND tenant_id=$2 AND context_id=$3 AND device_id<>ALL($4::uuid[]) AND sync_status<>\'removed\'',[id,session.tenantId,session.contextId,deviceIds]);}else{const photoRef=await storePersonPhoto(id,body.photoBase64);await client.query('INSERT INTO ops.people(id,tenant_id,context_id,name,email,status,contact,cpf,photo_ref,external_reference) VALUES($1,$2,$3,$4,$5,\'active\',$6,$7,$8,$9)',[id,session.tenantId,session.contextId,name,email,contact,cpf,photoRef,personExternalReference()]);}if(deviceIds.length){const devices=await client.query('SELECT id FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND id=ANY($3::uuid[]) AND kind=\'facial\'',[session.tenantId,session.contextId,deviceIds]);if(devices.rowCount!==deviceIds.length)fail(400,'VALIDATION_ERROR','Um dos dispositivos escolhidos n�o � um facial deste espa�o');const person=await client.query('SELECT external_reference FROM ops.people WHERE id=$1',[id]);for(const deviceId of deviceIds)await client.query('INSERT INTO ops.person_device_access(id,tenant_id,context_id,person_id,device_id,external_person_id,sync_status) VALUES($1,$2,$3,$4,$5,$6,\'pending\') ON CONFLICT(tenant_id,context_id,person_id,device_id) DO UPDATE SET desired_enabled=true,sync_status=\'pending\',updated_at=now()',[randomUUID(),session.tenantId,session.contextId,id,deviceId,person.rows[0].external_reference]);}await savePersonProfile(client,session,id,profile);const portalAccount=profile?await provisionPersonPortal(client,session,id,hashPassword,correlationId):null;await audit(client,session,match[1]?'person.profile.updated':'person.profile.created','Person',id,correlationId,{facialCount:deviceIds.length,hasPhoto:Boolean(body.photoBase64)});return {status:match[1]?200:201,body:{id,portalAccount}};}));const actualId=outcome.body.id;const account=outcome.body.portalAccount;const {sealedPassword,...safeAccount}=account||{};const password=sealedPassword?openPersonPassword(session,actualId,sealedPassword):null;if(!outcome.replayed)await syncPersonAccess(session,actualId);send(res,outcome.status,{id:actualId,portalAccount:account?{...safeAccount,password,receiptExpired:Boolean(sealedPassword&&!password)}:null,items:await listPeople(session)},correlationId,outcome.replayed?{'idempotency-replayed':'true'}:{});return true;}
async function facialDevicesHandler(req,res,session,correlationId){
  if(req.method!=='GET')return false;
  requireCapability(session,'people.read');
  const rows=await withTenant(session,client=>client.query("SELECT d.id,d.name,d.ip_address,d.vendor,d.device_model,d.status,d.api_port,EXISTS(SELECT 1 FROM ops.network_tunnels t WHERE t.tenant_id=d.tenant_id AND t.context_id=d.context_id AND t.condominium_id=d.condominium_id) AS requires_tunnel FROM ops.devices d WHERE d.tenant_id=$1 AND d.context_id=$2 AND d.kind IN ('facial','access-control') ORDER BY d.name",[session.tenantId,session.contextId]));
  const connected=await withTenant(session,async client=>{const result=[];for(const d of rows.rows)result.push({...d,connection_address:await resolveDeviceAddress(client,session,d.id)});return result;});
  const items=await refreshFacialStatus(connected,{interfaceName:wireguardProfile().interfaceName,tcpOpen,routeInterface:async(address)=>JSON.parse((await ip(['-j','route','get',String(address)])).stdout)[0]?.dev});
  send(res,200,{items},correlationId);return true;
}


async function hikvisionRequest(device,args){
 const c=await decryptDeviceSecret(device.did||device.device_id||device.id);
 const base=(device.api_scheme||'http')+'://'+(device.connection_address||device.ip_address)+':'+(Number(device.api_port)||80);
 let result;try{result=await execFile('curl',['--digest','-sS','--max-time','20','-w','\\n%{http_code}','-u',c.username+':'+c.password,...args.map(x=>x.replace('__BASE__',base))],{maxBuffer:1024*1024});}catch{throw new Error('Facial sem resposta; confira a conexao.');}
 const cut=result.stdout.lastIndexOf('\n'),status=Number(result.stdout.slice(cut+1)),body=result.stdout.slice(0,cut);
 let parsed;try{parsed=JSON.parse(body);}catch{throw new Error('Resposta invalida do facial (HTTP '+status+').');}
 if(![200,201].includes(status)||(parsed.statusCode!==undefined&&Number(parsed.statusCode)!==1)){
 const code=String(parsed.subStatusCode||'rejected').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80);
 throw new Error('Hikvision HTTP '+status+': '+code);
 }return parsed;
}
async function findFacialPerson(row){
 const response=await hikvisionRequest(row,['-X','POST','-H','Content-Type: application/json','--data',JSON.stringify({UserInfoSearchCond:{searchID:randomUUID(),searchResultPosition:0,maxResults:1,EmployeeNoList:[{employeeNo:row.external_person_id}]}}),'__BASE__/ISAPI/AccessControl/UserInfo/Search?format=json']);
 if(!response.UserInfoSearch)throw new Error('Consulta de confirmacao invalida.');
 return (response.UserInfoSearch.UserInfo||[]).find(u=>u.employeeNo===row.external_person_id)||null;
}
async function prepareIntelbrasFace(input){
 for(const quality of [3,5,8,12,18]){
  const image=await new Promise((resolve,reject)=>{const child=spawn('ffmpeg',['-hide_banner','-loglevel','error','-i','pipe:0','-vf','scale=500:600:force_original_aspect_ratio=decrease,pad=500:600:(ow-iw)/2:(oh-ih)/2:white','-frames:v','1','-q:v',String(quality),'-f','image2pipe','-vcodec','mjpeg','pipe:1'],{stdio:['pipe','pipe','ignore']});let size=0;const chunks=[];const timer=setTimeout(()=>{child.kill();reject(new Error('Conversao de foto excedeu o tempo.'));},10000);child.stdout.on('data',chunk=>{size+=chunk.length;if(size>1048576){child.kill();reject(new Error('Foto excessiva.'));}else chunks.push(chunk);});child.on('error',reject);child.on('close',code=>{clearTimeout(timer);code===0?resolve(Buffer.concat(chunks)):reject(new Error('Nao foi possivel preparar a foto.'));});child.stdin.on('error',()=>{});child.stdin.end(input);});
  if(image.length>0&&image.length<=102400)return image;
 }
 throw new Error('Nao foi possivel reduzir a foto para 100 KB.');
}
function hikvisionTime(iso){
 const d=new Date(iso);if(Number.isNaN(d.getTime()))return null;
 const p2=(n)=>String(n).padStart(2,'0');
 return `${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
}
async function syncPersonAccess(session,personId,deviceId=null){
 const rows=await withTenant(session,c=>c.query("SELECT a.id,a.device_id,a.external_person_id,a.sync_status,a.desired_enabled,p.name,p.photo_ref,p.valid_from,p.valid_until,d.id AS did,d.ip_address,d.api_scheme,d.api_port,d.integration_protocol,d.profile_id,a.intelbras_owner_verified FROM ops.person_device_access a JOIN ops.people p ON p.id=a.person_id JOIN ops.devices d ON d.id=a.device_id WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.person_id=$3 AND ($4::uuid IS NULL OR a.device_id=$4)",[session.tenantId,session.contextId,personId,deviceId]));
 for(const row of rows.rows){let stage='Conexao';try{
 if(row.integration_protocol==='intelbras-biot-cgi'){
  if(!deviceProfileById(row.profile_id)?.features?.includes('people'))throw new Error('Este modelo nao possui cadastro facial habilitado no perfil.');
  if(row.desired_enabled&&row.valid_until)throw new Error('Validade temporaria ainda nao disponivel neste perfil.');
  if(row.desired_enabled&&!row.photo_ref)throw new Error('Adicione uma foto antes de liberar o facial.');
  const credentials=await decryptDeviceSecret(row.did);
  const target={address:await deviceAddress(session,row),scheme:row.api_scheme||'http',port:Number(row.api_port)||80,...credentials};
  const image=row.desired_enabled?await prepareIntelbrasFace(await readFile(path.join(process.env.PERSON_PHOTO_DIR||'/opt/noduos/shared/person-photos',personId+'.jpg'))):null;
  const state=await syncIntelbrasPerson({target,row,image,markOwned:()=>withTenant(session,c=>c.query('UPDATE ops.person_device_access SET intelbras_owner_verified=true WHERE id=$1',[row.id]))});
  await withTenant(session,c=>c.query("UPDATE ops.person_device_access SET sync_status=$1,sync_message=$2,synced_at=now(),updated_at=now() WHERE id=$3",[state,state==='synced'?'Pessoa, foto e permissao confirmadas no facial':'Remocao confirmada no facial',row.id]));continue;
 }
 if(row.integration_protocol!=='hikvision-isapi')throw new Error('Perfil facial ainda nao suporta sincronizacao.');
 row.connection_address=await deviceAddress(session,row);
 if(!row.desired_enabled){
 stage='Remocao';if(await findFacialPerson(row))await hikvisionRequest(row,['-X','PUT','-H','Content-Type: application/json','--data',JSON.stringify({UserInfoDelCond:{EmployeeNoList:[{employeeNo:row.external_person_id}]}}),'__BASE__/ISAPI/AccessControl/UserInfo/Delete?format=json']);
 if(await findFacialPerson(row))throw new Error('Remocao ainda nao confirmada; tente novamente.');
 await withTenant(session,c=>c.query("UPDATE ops.person_device_access SET sync_status='removed',sync_message='Remocao confirmada no facial',synced_at=now(),updated_at=now() WHERE id=$1",[row.id]));continue;
 }
 stage='Cadastro';if(!row.photo_ref)throw new Error('Adicione uma foto antes de liberar o facial.');
 const validBegin=row.valid_from?hikvisionTime(row.valid_from):'2020-01-01T00:00:00';
 const validEnd=row.valid_until?hikvisionTime(row.valid_until):'2037-12-31T23:59:59';
 await hikvisionRequest(row,['-X','PUT','-H','Content-Type: application/json','--data',JSON.stringify({UserInfo:{employeeNo:row.external_person_id,name:row.name,userType:'normal',Valid:{enable:true,beginTime:validBegin,endTime:validEnd,timeType:'local'},doorRight:'1',RightPlan:[{doorNo:1,planTemplateNo:'1'}]}}),'__BASE__/ISAPI/AccessControl/UserInfo/SetUp?format=json']);
 stage='Foto';const photo=path.join(process.env.PERSON_PHOTO_DIR||'/opt/noduos/shared/person-photos',personId+'.jpg');
 await hikvisionRequest(row,['-X','PUT','-F','FaceDataRecord='+JSON.stringify({faceLibType:'blackFD',FDID:'1',FPID:row.external_person_id})+';type=application/json','-F','FaceImage=@'+photo+';type=image/jpeg','__BASE__/ISAPI/Intelligent/FDLib/FDSetUp?format=json']);
 stage='Confirmacao';const found=await findFacialPerson(row);
 if(!found||Number(found.numOfFace)<1||found.doorRight!=='1')throw new Error('Cadastro, foto ou permissao ainda nao confirmados.');
 await withTenant(session,c=>c.query("UPDATE ops.person_device_access SET sync_status='synced',sync_message='Cadastro, foto e permissao confirmados no facial',synced_at=now(),updated_at=now() WHERE id=$1",[row.id]));
 }catch(error){await withTenant(session,c=>c.query("UPDATE ops.person_device_access SET sync_status='failed',sync_message=$1,updated_at=now() WHERE id=$2",[(stage+': '+String(error.message)).slice(0,180),row.id]));}}
}
async function deletePerson(req,res,session,id,correlationId){
 if(!safeIdempotencyKey(req.headers['idempotency-key']))fail(400,'IDEMPOTENCY_KEY_REQUIRED','Chave de operacao obrigatoria.');
 const exists=await withTenant(session,async c=>{
 const p=await c.query('SELECT id,person_kind FROM ops.people WHERE id=$1 AND tenant_id=$2 AND context_id=$3 FOR UPDATE',[id,session.tenantId,session.contextId]);
 if(!p.rowCount)return false;
 if(p.rows[0].person_kind&&!['owner','admin'].includes(session.role))fail(403,'PERSON_PROFILE_DENIED','Somente o gestor pode excluir pessoas com vínculos de acesso.');
 await c.query("UPDATE ops.person_device_access SET desired_enabled=false,sync_status=CASE WHEN sync_status='removed' THEN 'removed' ELSE 'pending' END,updated_at=now() WHERE person_id=$1 AND tenant_id=$2 AND context_id=$3",[id,session.tenantId,session.contextId]);return true;
 });
 if(!exists){send(res,200,{deleted:true,items:await listPeople(session)},correlationId);return;}
 await syncPersonAccess(session,id);
 await withTenant(session,async c=>{
 const failed=await c.query("SELECT id FROM ops.person_device_access WHERE person_id=$1 AND tenant_id=$2 AND context_id=$3 AND (sync_status<>'removed' OR desired_enabled)",[id,session.tenantId,session.contextId]);
 if(failed.rowCount)fail(409,'FACIAL_DELETE_PENDING','Exclusao pendente: nao foi possivel confirmar a remocao em todos os faciais. Tente excluir novamente.');
 await audit(c,session,'person.deleted','Person',id,correlationId,{facialRemovalConfirmed:true});
 await c.query('SELECT core.remove_person_profile_links($1)',[id]);await c.query('DELETE FROM ops.people WHERE id=$1 AND tenant_id=$2 AND context_id=$3',[id,session.tenantId,session.contextId]);
 });
 await unlink(path.join(process.env.PERSON_PHOTO_DIR||'/opt/noduos/shared/person-photos',id+'.jpg')).catch(()=>{});
 send(res,200,{deleted:true,items:await listPeople(session)},correlationId);
}

async function hikvisionRemoteOpen(point,scope){
 const profile=deviceProfileById(point.profile_id);
 if(profile?.status!=='ready'||!profile.features?.includes('door-control'))return 'rejected';
 if(point.integration_protocol==='intelbras-mip1000'){
  try{if(!Number.isInteger(point.mip_device_address)||point.mip_device_address<1||point.mip_device_address>26)return 'rejected';const credentials=await decryptDeviceSecret(point.device_id);const target={address:await deviceAddress(scope,point),port:Number(point.api_port)||12356};const identity=await loginMip(target,credentials);return await openMipOutput(target,{userId:identity.userId,password:credentials.password,deviceAddress:point.mip_device_address,output:Number(point.door_number)});}catch{return 'unknown';}
 }
 if(point.integration_protocol==='intelbras-biot-cgi'){
  try{const credentials=await decryptDeviceSecret(point.device_id);return await openIntelbrasDoor({address:await deviceAddress(scope,point),scheme:point.api_scheme||'http',port:Number(point.api_port)||80,...credentials},Number(point.door_number));}catch{return 'unknown';}
 }
 if(point.integration_protocol!=='hikvision-isapi')return 'rejected';
 const credentials=await decryptDeviceSecret(point.device_id);
 const base=(point.api_scheme||'http')+'://'+await deviceAddress(scope,point)+':'+(Number(point.api_port)||80);
 const endpoint=base+'/ISAPI/AccessControl/RemoteControl/door/'+point.door_number;
 const xml='<RemoteControlDoor version="2.0" xmlns="http://www.isapi.org/ver20/XMLSchema"><cmd>open</cmd></RemoteControlDoor>';
 try{
  const result=await execFile('curl',['--digest','-sS','--max-time','5','-w','\n%{http_code}','-u',credentials.username+':'+credentials.password,'-X','PUT','-H','Content-Type: application/xml','--data',xml,endpoint],{timeout:6500,maxBuffer:16384});
  const cut=result.stdout.lastIndexOf('\n');if(cut<0)return 'unknown';
  const status=Number(result.stdout.slice(cut+1)),body=result.stdout.slice(0,cut);
  if(hikvisionOpenAccepted(status,body))return 'accepted';
  return status>=400?'rejected':'unknown';
 }catch{return 'unknown';}
}

async function evaluateLprAccessAutomations(session,event,correlationId){
 const recent=Math.abs(Date.now()-Date.parse(event.observedAt));if(!Number.isFinite(recent)||recent>20000)return;
 const automations=await withTenant(session,c=>c.query(`SELECT a.id,a.name,a.status,a.min_confidence,a.cooldown_seconds,a.profile_kinds,a.access_point_id,p.name AS point_name,p.status AS point_status,p.opening_enabled,p.camera_device_id,p.door_number,p.mip_device_address,p.device_id,d.profile_id,d.integration_protocol,d.api_scheme,d.api_port,d.ip_address FROM community.video_access_automations a JOIN community.access_points p ON p.id=a.access_point_id AND p.tenant_id=a.tenant_id AND p.context_id=a.context_id JOIN ops.devices d ON d.id=p.device_id AND d.tenant_id=p.tenant_id AND d.context_id=p.context_id WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.condominium_id=$3 AND a.camera_device_id=$4 AND a.trigger_type='lpr' AND a.status IN ('test','active') ORDER BY a.created_at`,[session.tenantId,session.contextId,session.condominiumId,event.deviceId]));
 for(const a of automations.rows){
  const profile=deviceProfileById(a.profile_id);let state='unmatched',vehicleId=null,detail='Placa não vinculada a veículo autorizado nesta passagem.';
  const vehicle=await withTenant(session,c=>c.query(`SELECT v.id,v.person_id,v.location_id,v.label FROM community.registered_vehicles v JOIN ops.people resident ON resident.id=v.person_id AND resident.tenant_id=v.tenant_id AND resident.context_id=v.context_id AND resident.status='active' AND (cardinality($5::text[])=0 OR resident.person_kind=ANY($5::text[])) JOIN community.assignments assignment ON assignment.person_id=v.person_id AND assignment.location_id=v.location_id AND assignment.tenant_id=v.tenant_id AND assignment.context_id=v.context_id AND assignment.status='active' AND assignment.valid_from<=now() AND (assignment.valid_until IS NULL OR assignment.valid_until>now()) WHERE v.tenant_id=$1 AND v.context_id=$2 AND v.condominium_id=$3 AND upper(regexp_replace(v.plate,'[^A-Z0-9]','','g'))=$4 AND v.enabled LIMIT 1`,[session.tenantId,session.contextId,session.condominiumId,event.plate,a.profile_kinds||[]]));
  if(Number(event.confidence)<Number(a.min_confidence)){state='low_confidence';detail='Confiança abaixo do limite definido.';}
  else if(vehicle.rowCount){vehicleId=vehicle.rows[0].id;state=a.status==='test'?'test_match':'authorized';detail=a.status==='test'?'Correspondência encontrada; modo de teste não aciona.':'Veículo autorizado para a unidade e passagem.';}
  const prepared=await withTenant(session,async c=>{
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`${session.tenantId}:${session.contextId}:${a.id}:${event.plate}`]);
   const cooldown=state==='authorized'?await c.query(`SELECT 1 FROM community.video_access_automation_runs WHERE tenant_id=$1 AND context_id=$2 AND automation_id=$3 AND plate=$4 AND state IN ('authorized','accepted','rejected','unknown') AND created_at>now()-($5::int * interval '1 second') LIMIT 1`,[session.tenantId,session.contextId,a.id,event.plate,a.cooldown_seconds]):{rowCount:0};
   if(cooldown.rowCount){state='failed';detail='A placa acionou recentemente; intervalo de proteção aplicado.';}
   const inserted=await c.query(`INSERT INTO community.video_access_automation_runs(tenant_id,context_id,automation_id,lpr_event_id,plate,confidence,vehicle_id,state,detail,controller_device_id,output_number,initiator_user_id,observed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT(tenant_id,context_id,automation_id,lpr_event_id) DO NOTHING RETURNING id`,[session.tenantId,session.contextId,a.id,event.id,event.plate,event.confidence,vehicleId,state,detail,a.device_id,a.door_number,session.userId,event.observedAt]);
   if(inserted.rowCount)await audit(c,session,'video.access_automation.evaluated','VideoAccessAutomation',a.id,correlationId,{runId:inserted.rows[0].id,plate:event.plate,confidence:event.confidence,state,pointId:a.access_point_id,controllerDeviceId:a.device_id,output:a.door_number,vehicleId});
   return inserted.rows[0]?.id||null;
  });
  if(!prepared||state!=='authorized')continue;
  const authorization=await withTenant(session,c=>c.query(`SELECT 1 FROM community.video_access_automations a JOIN community.access_points p ON p.id=a.access_point_id AND p.tenant_id=a.tenant_id AND p.context_id=a.context_id JOIN ops.video_lpr_selection lpr ON lpr.tenant_id=a.tenant_id AND lpr.context_id=a.context_id AND lpr.condominium_id=a.condominium_id AND lpr.device_id=a.camera_device_id AND lpr.selected JOIN community.registered_vehicles v ON v.tenant_id=a.tenant_id AND v.context_id=a.context_id AND v.condominium_id=a.condominium_id AND v.id=$4 AND v.enabled AND upper(regexp_replace(v.plate,'[^A-Z0-9]','','g'))=$5 JOIN ops.people resident ON resident.id=v.person_id AND resident.tenant_id=v.tenant_id AND resident.context_id=v.context_id AND resident.status='active' AND (coalesce(cardinality(a.profile_kinds),0)=0 OR resident.person_kind=ANY(a.profile_kinds)) JOIN community.assignments assignment ON assignment.tenant_id=v.tenant_id AND assignment.context_id=v.context_id AND assignment.person_id=v.person_id AND assignment.location_id=v.location_id AND assignment.status='active' AND assignment.valid_from<=now() AND (assignment.valid_until IS NULL OR assignment.valid_until>now()) WHERE a.id=$1 AND a.tenant_id=$2 AND a.context_id=$3 AND a.status='active' AND p.status='active' AND p.opening_enabled AND p.device_id=$6`,[a.id,session.tenantId,session.contextId,vehicleId,event.plate,a.device_id]));
  if(a.status!=='active'||a.point_status!=='active'||!a.opening_enabled||profile?.status!=='ready'||!profile.features?.includes('door-control')||!authorization.rowCount){await withTenant(session,c=>c.query(`UPDATE community.video_access_automation_runs SET state='failed',detail='Passagem, permissão ou equipamento indisponível; acionamento bloqueado.',updated_at=now() WHERE id=$1 AND tenant_id=$2 AND context_id=$3`,[prepared,session.tenantId,session.contextId]));continue;}
  let outcome=await hikvisionRemoteOpen(a,session),attempts=1;if(outcome==='rejected'){outcome=await hikvisionRemoteOpen(a,session);attempts=2;}
  await withTenant(session,async c=>{await c.query(`UPDATE community.video_access_automation_runs SET state=$1,attempt_count=$2,detail=$3,updated_at=now() WHERE id=$4 AND tenant_id=$5 AND context_id=$6`,[outcome,attempts,outcome==='accepted'?'Comando aceito pelo equipamento; abertura física não confirmada.':outcome==='rejected'?'Equipamento rejeitou duas tentativas.':'Resposta incerta; não houve nova tentativa.',prepared,session.tenantId,session.contextId]);await audit(c,session,'video.access_automation.result','VideoAccessAutomation',a.id,correlationId,{runId:prepared,plate:event.plate,state:outcome,attempts,pointId:a.access_point_id,controllerDeviceId:a.device_id,output:a.door_number,vehicleId});});
 }
}

async function evaluateRuleTriggeredAutomations(session,incident,correlationId){
 const automations=await withTenant(session,c=>c.query(`SELECT a.id,a.name,a.status,a.min_confidence,a.cooldown_seconds,a.action_type,a.access_point_id,p.status AS point_status,p.opening_enabled,p.door_number,p.mip_device_address,p.device_id,d.profile_id,d.integration_protocol,d.api_scheme,d.api_port,d.ip_address FROM community.video_access_automations a LEFT JOIN community.access_points p ON p.id=a.access_point_id AND p.tenant_id=a.tenant_id AND p.context_id=a.context_id LEFT JOIN ops.devices d ON d.id=p.device_id AND d.tenant_id=p.tenant_id AND d.context_id=p.context_id WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.condominium_id=$3 AND a.camera_device_id=$4 AND a.trigger_type=$5 AND a.action_type IN ('notify','door-control') AND a.status IN ('test','active') ORDER BY a.created_at`,[session.tenantId,session.contextId,session.condominiumId,incident.deviceId,incident.kind]));
 for(const a of automations.rows){
  if(incident.confidence!=null&&Number(incident.confidence)<Number(a.min_confidence))continue;
  if(a.action_type==='notify'){
   await withTenant(session,async c=>{
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`${session.tenantId}:${session.contextId}:${a.id}:${incident.id}`]);
    const cooldown=await c.query(`SELECT 1 FROM community.video_rule_automation_runs WHERE tenant_id=$1 AND context_id=$2 AND automation_id=$3 AND state='notified' AND created_at>now()-($4::int * interval '1 second') LIMIT 1`,[session.tenantId,session.contextId,a.id,a.cooldown_seconds]);
    const state=cooldown.rowCount?'failed':'notified';
    const detail=cooldown.rowCount?'Automação disparou recentemente; intervalo de proteção aplicado.':(a.status==='test'?'Modo de teste: notificação enviada apenas para validação.':'Notificação enviada.');
    const inserted=await c.query(`INSERT INTO community.video_rule_automation_runs(tenant_id,context_id,automation_id,incident_id,rule_id,kind,confidence,state,detail) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(tenant_id,context_id,automation_id,incident_id) DO NOTHING RETURNING id`,[session.tenantId,session.contextId,a.id,incident.id,incident.ruleId,incident.kind,incident.confidence,state,detail]);
    if(inserted.rowCount)await audit(c,session,'video.rule_automation.evaluated','VideoAccessAutomation',a.id,correlationId,{runId:inserted.rows[0].id,incidentId:incident.id,state});
    if(inserted.rowCount&&state==='notified')await storeAlert(c,session,{type:'video.automation.notify',severity:'medium',title:a.name,detail:'Acionado pela câmera; regra: '+incident.kind,sourceKey:'automation:'+a.id+':'+incident.id,targetType:'video',targetId:incident.id,condominiumId:session.condominiumId,occurredAt:incident.observedAt});
   });
   continue;
  }
  // action_type==='door-control': aciona uma saida fisica direto, sem checagem de identidade
  // (diferente do LPR, que so abre apos casar com um veiculo cadastrado). O modo de teste nunca
  // chega a acionar o equipamento de verdade — so prova que acionaria (state='test_match').
  const profile=deviceProfileById(a.profile_id);
  const ready=a.point_status==='active'&&a.opening_enabled&&profile?.status==='ready'&&profile.features?.includes('door-control');
  const prepared=await withTenant(session,async c=>{
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`${session.tenantId}:${session.contextId}:${a.id}:${incident.id}`]);
   const cooldown=await c.query(`SELECT 1 FROM community.video_rule_automation_runs WHERE tenant_id=$1 AND context_id=$2 AND automation_id=$3 AND state IN ('accepted','test_match') AND created_at>now()-($4::int * interval '1 second') LIMIT 1`,[session.tenantId,session.contextId,a.id,a.cooldown_seconds]);
   let state,detail;
   if(cooldown.rowCount){state='failed';detail='Automação disparou recentemente; intervalo de proteção aplicado.';}
   else if(!ready){state='failed';detail='Passagem, permissão ou equipamento indisponível; acionamento bloqueado.';}
   else if(a.status==='test'){state='test_match';detail='Modo de teste: aqui acionaria a saída, mas não foi comandada.';}
   else{state='pending';detail='Comandando equipamento…';}
   const inserted=await c.query(`INSERT INTO community.video_rule_automation_runs(tenant_id,context_id,automation_id,incident_id,rule_id,kind,confidence,state,detail,controller_device_id,output_number) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(tenant_id,context_id,automation_id,incident_id) DO NOTHING RETURNING id`,[session.tenantId,session.contextId,a.id,incident.id,incident.ruleId,incident.kind,incident.confidence,state,detail,a.device_id,a.door_number]);
   if(inserted.rowCount)await audit(c,session,'video.rule_automation.evaluated','VideoAccessAutomation',a.id,correlationId,{runId:inserted.rows[0].id,incidentId:incident.id,state});
   return inserted.rows[0]?{id:inserted.rows[0].id,state}:null;
  });
  if(!prepared||prepared.state!=='pending')continue;
  let outcome=await hikvisionRemoteOpen(a,session),attempts=1;if(outcome==='rejected'){outcome=await hikvisionRemoteOpen(a,session);attempts=2;}
  await withTenant(session,async c=>{await c.query(`UPDATE community.video_rule_automation_runs SET state=$1,attempt_count=$2,detail=$3 WHERE id=$4 AND tenant_id=$5 AND context_id=$6`,[outcome,attempts,outcome==='accepted'?'Comando aceito pelo equipamento; abertura física não confirmada.':outcome==='rejected'?'Equipamento rejeitou duas tentativas.':'Resposta incerta; não houve nova tentativa.',prepared.id,session.tenantId,session.contextId]);await audit(c,session,'video.rule_automation.result','VideoAccessAutomation',a.id,correlationId,{runId:prepared.id,incidentId:incident.id,state:outcome,attempts});});
 }
}

async function portalOpeningHandler(req,res,url,session,correlationId){
 const match=/^\/v1\/portal\/openings(?:\/([0-9a-f-]{36})\/(preview|activate))?$/i.exec(url.pathname);
 if(!match)return false;
 if(session.role!=='end_user')fail(403,'PORTAL_ONLY','Disponível somente no portal pessoal.');
 await communityAccess.requireResidentEntitlement(session,'remote_open');
 if(!match[1]){
  if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  const items=await withTenant(session,c=>listAuthorizedOpeningPoints(c,session));
  send(res,200,{items},correlationId);return true;
 }
 if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
 sameOrigin(req);const pointId=match[1];
 if(match[2]==='preview'){
  rateLimit('portal-video:'+session.userId,5,60000);
  const point=await withTenant(session,c=>authorizedOpeningPoint(c,session,pointId));
  const camera=await withTenant(session,async c=>(await c.query('SELECT id,name,kind,ip_address,api_port,profile_id FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND kind IN (\'camera\',\'nvr\')',[point.camera_device_id,session.tenantId,session.contextId])).rows[0]);
  if(!camera)fail(409,'CAMERA_UNAVAILABLE','A câmera vinculada não está disponível.');
  const preview=await startStreamPreview(camera,{ownerUserId:session.userId,pointId,scope:session});
  await withTenant(session,c=>audit(c,session,'community.opening.video_started','CommunityAccessPoint',pointId,correlationId,{}));
  send(res,201,preview,correlationId);return true;
 }
 if(!safeIdempotencyKey(req.headers['idempotency-key']))fail(400,'IDEMPOTENCY_KEY_REQUIRED','Chave da operação obrigatória.');
 const key=req.headers['idempotency-key'];
 const existing=await withTenant(session,async c=>(await c.query('SELECT id,state,access_point_id FROM community.remote_open_attempts WHERE tenant_id=$1 AND context_id=$2 AND user_id=$3 AND idempotency_key=$4',[session.tenantId,session.contextId,session.userId,key])).rows[0]);
 if(existing){if(existing.access_point_id!==pointId)fail(409,'IDEMPOTENCY_CONFLICT','Esta chave pertence a outro ponto de acesso.');send(res,200,{attemptId:existing.id,state:existing.state},correlationId);return true;}
 rateLimit('portal-open:'+session.userId,4,30000);
 const body=await readJson(req),previewId=body?.previewId;
 if(typeof previewId!=='string'||!/^[A-Za-z0-9_-]{40,}$/.test(previewId))fail(400,'VIDEO_REQUIRED','Abra o vídeo deste acesso antes de solicitar a abertura.');
 const preview=streamPreviews.get(previewId);
 if(preview&&!preview.seenLive)await previewStatus(preview);
 if(preview?.ownerUserId!==session.userId||preview?.pointId!==pointId||preview.expiresAt<=Date.now()||!preview.seenLive)fail(409,'VIDEO_NOT_VIEWED','Veja a câmera deste acesso antes de solicitar a abertura.');
 const prepared=await withTenant(session,async c=>{
  const point=await authorizedOpeningPoint(c,session,pointId);
  const profile=deviceProfileById(point.profile_id);
  if(!['hikvision-isapi','intelbras-biot-cgi','intelbras-mip1000'].includes(point.integration_protocol)||profile?.status!=='ready'||!profile.features?.includes('door-control'))fail(409,'DEVICE_NOT_HOMOLOGATED','Esta controladora ainda não pode ser aberta pelo portal.');
  await c.query('SELECT id FROM community.access_points WHERE id=$1 AND tenant_id=$2 AND context_id=$3 FOR UPDATE',[pointId,session.tenantId,session.contextId]);
  const previous=(await c.query('SELECT id,state FROM community.remote_open_attempts WHERE tenant_id=$1 AND context_id=$2 AND user_id=$3 AND idempotency_key=$4',[session.tenantId,session.contextId,session.userId,key])).rows[0];
  if(previous)return {id:previous.id,state:previous.state,replayed:true};
  const recent=(await c.query("SELECT id FROM community.remote_open_attempts WHERE tenant_id=$1 AND context_id=$2 AND access_point_id=$3 AND created_at>now()-interval '2 seconds' ORDER BY created_at DESC LIMIT 1",[session.tenantId,session.contextId,pointId])).rows[0];
  if(recent)fail(429,'OPENING_COOLDOWN','Aguarde antes de solicitar outra abertura.');
  const id=randomUUID();
  await c.query("INSERT INTO community.remote_open_attempts(id,tenant_id,context_id,user_id,person_id,access_point_id,idempotency_key,state,correlation_id) VALUES($1,$2,$3,$4,$5,$6,$7,'pending',$8)",[id,session.tenantId,session.contextId,session.userId,point.personId,pointId,key,correlationId]);
  await audit(c,session,'community.opening.requested','CommunityAccessPoint',pointId,correlationId,{attemptId:id});
  return {id,state:'pending',point,replayed:false};
 });
 if(prepared.replayed){send(res,200,{attemptId:prepared.id,state:prepared.state},correlationId);return true;}
 // This physical command is deliberately not queued or retried. A timeout is
 // unknown, never a reason to send a second pulse.
 const state=await hikvisionRemoteOpen(prepared.point,session);
 await withTenant(session,async c=>{
  await c.query('UPDATE community.remote_open_attempts SET state=$1,completed_at=now() WHERE id=$2 AND tenant_id=$3 AND context_id=$4 AND state=\'pending\'',[state,prepared.id,session.tenantId,session.contextId]);
  await audit(c,session,'community.opening.result','CommunityAccessPoint',pointId,correlationId,{attemptId:prepared.id,state});
 });
 send(res,200,{attemptId:prepared.id,state},correlationId);return true;
}

async function managerCameraRows(session){
 return withTenant(session,async c=>{
  const habilitada=(await c.query("SELECT 1 FROM core.effective_modules() WHERE module_id='condo.cameras'")).rows.length>0;
  if(!habilitada)return {availableCameras:[],cameras:[]};
  const devices=(await c.query("SELECT d.id,d.name,d.kind,CASE WHEN m.checked_at>now()-interval '90 seconds' THEN d.status ELSE 'warning' END AS status FROM ops.devices d LEFT JOIN ops.device_monitor_state m ON m.device_id=d.id AND m.tenant_id=d.tenant_id AND m.context_id=d.context_id WHERE d.tenant_id=$1 AND d.context_id=$2 AND d.kind IN ('camera','nvr') ORDER BY d.name,d.id LIMIT 100",[session.tenantId,session.contextId])).rows;
  const slots=(await c.query('SELECT slot,device_id FROM ops.manager_camera_slots WHERE tenant_id=$1 AND context_id=$2 ORDER BY slot',[session.tenantId,session.contextId])).rows;
  const chosen=slots.length?Array.from({length:8},(_,i)=>slots.find(row=>row.slot===i+1)?.device_id||null):Array.from({length:8},(_,i)=>devices[i]?.id||null);
  const points=(await c.query("SELECT p.id,p.name,p.camera_device_id,p.door_number,p.opening_enabled,p.status,controller.name AS controller_name,controller.profile_id,controller.integration_protocol FROM community.access_points p LEFT JOIN ops.devices controller ON controller.id=p.device_id AND controller.tenant_id=p.tenant_id AND controller.context_id=p.context_id WHERE p.tenant_id=$1 AND p.context_id=$2 AND p.camera_device_id IS NOT NULL ORDER BY p.name",[session.tenantId,session.contextId])).rows;
  return {availableCameras:devices,cameras:chosen.map((id,i)=>({slot:i+1,...(devices.find(row=>row.id===id)||{}),accessPoints:points.filter(row=>row.camera_device_id===id).map(row=>({id:row.id,name:row.name,controllerName:row.controller_name,openingReady:row.status==='active'&&row.opening_enabled===true&&['hikvision-isapi','intelbras-biot-cgi','intelbras-mip1000'].includes(row.integration_protocol)&&deviceProfileById(row.profile_id)?.status==='ready'&&deviceProfileById(row.profile_id)?.features?.includes('door-control')}))}))};
 });
}

async function refreshManagerFacials(session,{intelbrasOnly=false}={}){
 const devices=await withTenant(session,c=>c.query("SELECT id,name,ip_address,api_scheme,api_port,profile_id,integration_protocol,status FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND kind='facial' AND integration_protocol IN ('hikvision-isapi','intelbras-biot-cgi') ORDER BY name",[session.tenantId,session.contextId])).then(result=>result.rows);
 if(intelbrasOnly)devices.splice(0,devices.length,...devices.filter(device=>device.integration_protocol==='intelbras-biot-cgi'));
 devices.sort((a,b)=>(facialPollState.get(session.contextId+':'+a.id)?.at||0)-(facialPollState.get(session.contextId+':'+b.id)?.at||0));
 let attempted=0;
 for(const device of devices){
  const key=session.contextId+':'+device.id,prior=facialPollState.get(key);
  if(prior?.running||Date.now()-(prior?.at||0)<45000)continue;
  if(attempted++>=8)break;
  facialPollState.set(key,{running:true,at:Date.now(),error:null});
  try{
   const target={...device,connection_address:await deviceAddress(session,device)};
   if(device.integration_protocol==='intelbras-biot-cgi'){
    const credentials=await decryptDeviceSecret(device.id);
    const cursor=await withTenant(session,async c=>(await c.query('SELECT next_offset,history_complete FROM ops.intelbras_access_cursors WHERE tenant_id=$1 AND context_id=$2 AND device_id=$3',[session.tenantId,session.contextId,device.id])).rows[0]||{next_offset:0,history_complete:false});
    const offset=Number(cursor.next_offset||0);
    const fetchPage=async (start,count=1)=>parseIntelbrasAccessRecords(await intelbrasAccessRequest({address:target.connection_address,scheme:target.api_scheme||'http',port:Number(target.api_port)||80,...credentials,path:`/cgi-bin/recordFinder.cgi?action=doSeekFind&name=AccessControlCardRec&count=${count}&offset=${start}`}));
    let end=intelbrasHistoryEnds.get(key);
    if(end===undefined)end=await findHistoryEnd(fetchPage,offset);
    const window=await readHistoryWindow(fetchPage,end);
    const restartBackfill=needsBackfillRestart(offset,window.end,window.reset);
    const older=await readHistoricalBatch(fetchPage,restartBackfill?0:offset,restartBackfill?false:cursor.history_complete);
    const records=[...window.records,...older.records];
    await withTenant(session,async c=>{
     const people=(await c.query("SELECT name,external_reference FROM ops.people WHERE tenant_id=$1 AND context_id=$2 AND status='active'",[session.tenantId,session.contextId])).rows;
     const names=new Map(people.filter(p=>p.external_reference).map(p=>[intelbrasPersonId(p.external_reference),p]));
     for(const event of records){
      const person=event.userId?names.get(event.userId):null;
      const eventKey=`intelbras:${event.recordId}:${event.occurredAt}`;
      await c.query('INSERT INTO ops.intelbras_access_events(tenant_id,context_id,device_id,event_key,occurred_at,person_name,employee_no,access_method,access_result,access_door,access_direction,reader_id,failure_code,device_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT(tenant_id,context_id,device_id,event_key) DO UPDATE SET reader_id=COALESCE(EXCLUDED.reader_id,ops.intelbras_access_events.reader_id),failure_code=COALESCE(EXCLUDED.failure_code,ops.intelbras_access_events.failure_code),device_user_id=COALESCE(EXCLUDED.device_user_id,ops.intelbras_access_events.device_user_id) WHERE (EXCLUDED.reader_id IS NOT NULL AND ops.intelbras_access_events.reader_id IS NULL) OR (EXCLUDED.failure_code IS NOT NULL AND ops.intelbras_access_events.failure_code IS NULL) OR (EXCLUDED.device_user_id IS NOT NULL AND ops.intelbras_access_events.device_user_id IS NULL)',[session.tenantId,session.contextId,device.id,eventKey,event.occurredAt,person?.name||event.personName||null,person?.external_reference||null,event.method,event.status,event.door,event.direction,event.readerId,event.failureCode,event.userId]);
     }
     await c.query('INSERT INTO ops.intelbras_access_cursors(tenant_id,context_id,device_id,next_offset,history_complete) VALUES($1,$2,$3,$4,$5) ON CONFLICT(tenant_id,context_id,device_id) DO UPDATE SET next_offset=EXCLUDED.next_offset,history_complete=EXCLUDED.history_complete,updated_at=now()',[session.tenantId,session.contextId,device.id,older.offset,older.complete]);
    });
    intelbrasHistoryEnds.set(key,window.end);
    facialPollState.set(key,{running:false,at:Date.now(),error:null});continue;
   }
   // Hikvision minor codes 75/76 and 77/78 identify face authentication,
   // unlike door-contact and controller events that also use major 5.
   const events=[];
   for(const minor of [75,76,77,78]){
    let position=0;
    try{const count=await hikvisionRequest(target,['-X','POST','-H','Content-Type: application/json','--data',JSON.stringify({AcsEventTotalNumCond:{major:5,minor}}),'__BASE__/ISAPI/AccessControl/AcsEventTotalNum?format=json']);position=Math.max(0,(Number(count.AcsEventTotalNum?.totalNum)||0)-15);}catch{}
    const response=await hikvisionRequest(target,['-X','POST','-H','Content-Type: application/json','--data',JSON.stringify({AcsEventCond:{searchID:randomUUID(),searchResultPosition:position,maxResults:15,major:5,minor}}),'__BASE__/ISAPI/AccessControl/AcsEvent?format=json']);
    const list=response.AcsEvent?.InfoList||response.AcsEvent?.infoList||[];
    if(!Array.isArray(list))throw new Error('Formato de eventos não reconhecido.');
    events.push(...list.filter(item=>Number(item.minor)===minor));
   }
   await withTenant(session,async c=>{
    for(const item of events){
     const occurredAt=new Date(item.time||item.dateTime||'');if(Number.isNaN(occurredAt.getTime()))continue;
     const employee=String(item.employeeNoString||item.employeeNo||'').slice(0,80)||null;
     const name=String(item.name||'').slice(0,120)||null;
     const eventKey=String(item.serialNo||tokenHash(JSON.stringify([item.time,employee,item.major,item.minor,item.cardNo]))).slice(0,160);
     await c.query('INSERT INTO ops.facial_access_events(tenant_id,context_id,device_id,event_key,occurred_at,person_name,employee_no,major,minor) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING',[session.tenantId,session.contextId,device.id,eventKey,occurredAt,name,employee,Number(item.major)||null,Number(item.minor)||null]);
    }
   });
   facialPollState.set(key,{running:false,at:Date.now(),error:null});
  }catch(error){facialPollState.set(key,{running:false,at:Date.now(),error:String(error.message).slice(0,120)});}
 }
}

async function resolveManagerEventNames(session,events){
 if(!events.some(event=>event.source==='intelbras'&&event.device_user_id))return events;
 const people=await withTenant(session,c=>c.query('SELECT name,external_reference FROM ops.people WHERE tenant_id=$1 AND context_id=$2 AND external_reference IS NOT NULL',[session.tenantId,session.contextId]));
 return resolveIntelbrasEventNames(events,people.rows,intelbrasPersonId);
}

async function managerOverviewHandler(req,res,url,session,correlationId){
 if(!url.pathname.startsWith('/v1/manager/'))return false;
 requireCapability(session,'overview.read');
 if(session.user.contextKind!=='organization'||!['owner','admin','operator'].includes(session.role))fail(403,'MANAGER_ONLY','Disponível apenas à gestão deste ambiente.');
 const pathName=url.pathname;
 if(pathName==='/v1/manager/local-camera-agents'){
  if(req.method==='GET'){
   requireCapability(session,'condo.cameras.write');
   const agents=await withTenant(session,c=>c.query('SELECT id,label,condominium_id,created_at,last_seen_at,revoked_at FROM ops.local_camera_agents WHERE tenant_id=$1 AND context_id=$2 ORDER BY created_at DESC LIMIT 50',[session.tenantId,session.contextId]));
   send(res,200,{items:agents.rows},correlationId);return true;
  }
  if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  sameOrigin(req);requireCapability(session,'condo.cameras.write');
  if(!['owner','admin'].includes(session.role))fail(403,'MANAGER_CONFIGURATION_ONLY','Somente o gestor pode conectar um computador.');
  rateLimit(`local-camera-agent-create:${session.contextId}`,5,60000);
  const body=await readJson(req),cameraId=body?.cameraId;
  if(!safeUuid(cameraId))fail(400,'VALIDATION_ERROR','Selecione uma câmera da portaria.');
  const wall=await managerCameraRows(session);if(!wall.cameras.some(camera=>camera.id===cameraId))fail(404,'CAMERA_NOT_ON_WALL','Selecione uma câmera da portaria.');
  const id=randomUUID(),secret=token(48),label=text(body.label||'Computador da portaria','Nome',100);
  const condoId=await withTenant(session,async c=>{
   const camera=(await c.query("SELECT condominium_id FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND kind IN ('camera','nvr')",[cameraId,session.tenantId,session.contextId])).rows[0];
   if(!camera?.condominium_id)fail(409,'CAMERA_SCOPE','Câmera sem ambiente definido.');
   await c.query('INSERT INTO ops.local_camera_agents(id,tenant_id,context_id,condominium_id,created_by,label,token_hash) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,session.tenantId,session.contextId,camera.condominium_id,session.userId,label,tokenHash(secret)]);
   await audit(c,session,'local_camera_agent.created','LocalCameraAgent',id,correlationId,{condominiumId:camera.condominium_id});return camera.condominium_id;
  });
  send(res,201,{id,secret,condominiumId:condoId,contextId:session.contextId},correlationId);return true;
 }
 const localAgentDelete=/^\/v1\/manager\/local-camera-agents\/([0-9a-f-]{36})$/i.exec(pathName);
 if(localAgentDelete){
  if(req.method!=='DELETE')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');sameOrigin(req);requireCapability(session,'condo.cameras.write');
  if(!['owner','admin'].includes(session.role))fail(403,'MANAGER_CONFIGURATION_ONLY','Somente o gestor pode desconectar um computador.');
  await withTenant(session,async c=>{const r=await c.query('UPDATE ops.local_camera_agents SET revoked_at=COALESCE(revoked_at,now()) WHERE id=$1 AND tenant_id=$2 AND context_id=$3 RETURNING id',[localAgentDelete[1],session.tenantId,session.contextId]);if(!r.rowCount)fail(404,'NOT_FOUND','Computador não encontrado.');await audit(c,session,'local_camera_agent.revoked','LocalCameraAgent',localAgentDelete[1],correlationId,{});});
  send(res,200,{revoked:true},correlationId);return true;
 }
 if(pathName==='/v1/manager/access-events'){
  if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  if(url.searchParams.get('mode')==='cursor'){
   let anchor=null;const value=url.searchParams.get('cursor');
   if(value){try{anchor=decodeAccessCursor(value);}catch{fail(400,'VALIDATION_ERROR','Página inválida.');}}
   const term=(url.searchParams.get('search')||'').trim();
   if(term.length>100)fail(400,'VALIDATION_ERROR','Busca muito longa.');
   let matchingIds=[];
   if(term){const people=await withTenant(session,c=>c.query('SELECT external_reference FROM ops.people WHERE tenant_id=$1 AND context_id=$2 AND external_reference IS NOT NULL AND length(external_reference)>0 AND position(lower($3) in lower(name))>0 LIMIT 5001',[session.tenantId,session.contextId,term]));if(people.rows.length>5000)fail(400,'VALIDATION_ERROR','Seja mais específico na busca.');matchingIds=people.rows.map(p=>intelbrasPersonId(p.external_reference));} 
   const result=await withTenant(session,c=>c.query(`SELECT e.occurred_at,to_char(e.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time,e.event_key,e.device_id,coalesce(p.name,e.person_name) AS person_name,e.employee_no,e.major,e.minor,e.source,e.access_method,e.access_result,e.access_door,e.access_direction,e.reader_id,e.failure_code,e.device_user_id,d.name AS device_name FROM ops.manager_access_events e JOIN ops.devices d ON d.id=e.device_id AND d.tenant_id=e.tenant_id AND d.context_id=e.context_id LEFT JOIN ops.people p ON p.tenant_id=e.tenant_id AND p.context_id=e.context_id AND p.external_reference=e.employee_no WHERE e.tenant_id=$1 AND e.context_id=$2 AND (e.source='intelbras' OR e.minor IN (75,76,77,78)) AND ($3::timestamptz IS NULL OR (e.occurred_at,e.event_key,e.device_id,e.source)<($3::timestamptz,$4::text,$5::uuid,$6::text)) AND ($7::text IS NULL OR position(lower($7) in lower(concat_ws(' ',p.name,e.person_name,e.employee_no,e.device_user_id,d.name)))>0 OR (e.source='intelbras' AND e.device_user_id=ANY($8::text[]))) ORDER BY e.occurred_at DESC,e.event_key DESC,e.device_id DESC,e.source DESC LIMIT 51`,[session.tenantId,session.contextId,...(anchor||[null,null,null,null]),term||null,matchingIds]));
   const page=result.rows.slice(0,50),nextCursor=result.rows.length>50?encodeAccessCursor(page.at(-1)):null;
   const items=page.map(({cursor_time,event_key,device_id,...row})=>row);
   send(res,200,{items:await resolveManagerEventNames(session,items),nextCursor},correlationId);return true;
  }
  const offset=Number(url.searchParams.get('offset')||0);
  if(!Number.isInteger(offset)||offset<0||offset>100000)fail(400,'VALIDATION_ERROR','Página inválida.');
  const rows=await withTenant(session,c=>c.query("SELECT e.device_id,e.occurred_at,coalesce(p.name,e.person_name) AS person_name,e.employee_no,e.major,e.minor,e.source,e.access_method,e.access_result,e.access_door,e.access_direction,e.reader_id,e.failure_code,e.device_user_id,d.name AS device_name FROM ops.manager_access_events e JOIN ops.devices d ON d.id=e.device_id AND d.tenant_id=e.tenant_id AND d.context_id=e.context_id LEFT JOIN ops.people p ON p.tenant_id=e.tenant_id AND p.context_id=e.context_id AND p.external_reference=e.employee_no WHERE e.tenant_id=$1 AND e.context_id=$2 AND (e.source='intelbras' OR e.minor IN (75,76,77,78)) ORDER BY e.occurred_at DESC,e.event_key DESC LIMIT 51 OFFSET $3",[session.tenantId,session.contextId,offset]));
  send(res,200,{items:await resolveManagerEventNames(session,rows.rows.slice(0,50)),nextOffset:rows.rows.length>50?offset+50:null},correlationId);return true;
 }
 if(pathName==='/v1/manager/activity-log'){
  if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  const term=(url.searchParams.get('search')||'').trim();
  const offset=Number(url.searchParams.get('offset')||0);
  if(!Number.isInteger(offset)||offset<0||offset>100000)fail(400,'VALIDATION_ERROR','Página inválida.');
  if(term.length>100)fail(400,'VALIDATION_ERROR','Busca muito longa.');
  const like=term?`%${term.toLowerCase().replace(/[%_]/g,m=>'\\'+m)}%`:null;
  const rows=await withTenant(session,c=>c.query(`
    SELECT * FROM (
      SELECT e.occurred_at AS at,'acesso' AS kind,coalesce(p.name,e.person_name,'Pessoa não identificada') AS person,NULL::text AS plate,coalesce(e.device_user_id,e.employee_no) AS tag,d.name AS device,
        (CASE WHEN e.source='intelbras' THEN 'Facial' WHEN e.access_method=15 THEN 'Facial' WHEN e.access_method=1 THEN 'Cartão' WHEN e.access_method=0 THEN 'Senha' WHEN e.access_method=6 THEN 'Digital' ELSE 'Método '||coalesce(e.access_method::text,'não informado') END) AS method,
        coalesce(e.access_result,'não informado') AS result
      FROM ops.manager_access_events e JOIN ops.devices d ON d.id=e.device_id AND d.tenant_id=e.tenant_id AND d.context_id=e.context_id
      LEFT JOIN ops.people p ON p.tenant_id=e.tenant_id AND p.context_id=e.context_id AND p.external_reference=e.employee_no
      WHERE e.tenant_id=$1 AND e.context_id=$2 AND (e.source='intelbras' OR e.minor IN (75,76,77,78))
      UNION ALL
      SELECT e.occurred_at,'acesso',e.payload->>'person',NULL::text,e.payload->>'userId',d.name,
        (e.payload->>'method')||' · '||(e.payload->>'action'),e.payload->>'result'
      FROM ops.mip_access_events e JOIN ops.devices d ON d.id=e.device_id AND d.tenant_id=e.tenant_id AND d.context_id=e.context_id
      WHERE e.tenant_id=$1 AND e.context_id=$2
      UNION ALL
      SELECT e.observed_at,'placa',NULL::text,e.plate,NULL::text,d.name,
        round(e.confidence::numeric*100)::text||'%',NULL::text
      FROM ops.video_lpr_events e JOIN ops.devices d ON d.id=e.device_id AND d.tenant_id=e.tenant_id AND d.context_id=e.context_id
      WHERE e.tenant_id=$1 AND e.context_id=$2
    ) q
    WHERE $3::text IS NULL OR lower(concat_ws(' ',q.person,q.plate,q.tag,q.device)) LIKE $3::text
    ORDER BY q.at DESC LIMIT 50 OFFSET $4
  `,[session.tenantId,session.contextId,like,offset]));
  send(res,200,{items:rows.rows,nextOffset:rows.rows.length===50?offset+50:null},correlationId);return true;
 }
 if(pathName==='/v1/manager/facial-events/refresh'){
  if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');sameOrigin(req);rateLimit('facial-poll:'+session.contextId,2,45000);
  await refreshManagerFacials(session);send(res,200,{refreshed:true},correlationId);return true;
 }
 if(pathName==='/v1/manager/camera-wall'){
  if(req.method!=='PUT')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');sameOrigin(req);
  if(!['owner','admin'].includes(session.role))fail(403,'MANAGER_CONFIGURATION_ONLY','Somente o gestor pode configurar a videowall.');
  const body=await readJson(req),ids=body?.deviceIds;
  if(!Array.isArray(ids)||ids.length!==8||ids.some(id=>id!==null&&!safeUuid(id))||new Set(ids.filter(Boolean)).size!==ids.filter(Boolean).length)fail(400,'VALIDATION_ERROR','Selecione até oito câmeras, sem repetir.');
  await withTenant(session,async c=>{
   const selected=ids.filter(Boolean);
   if(selected.length){const count=(await c.query("SELECT count(*)::int AS n FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND id=ANY($3::uuid[]) AND kind IN ('camera','nvr')",[session.tenantId,session.contextId,selected])).rows[0].n;if(count!==selected.length)fail(400,'CAMERA_SCOPE','Há uma câmera fora deste ambiente.');}
   await c.query('DELETE FROM ops.manager_camera_slots WHERE tenant_id=$1 AND context_id=$2',[session.tenantId,session.contextId]);
   for(let i=0;i<ids.length;i++)await c.query('INSERT INTO ops.manager_camera_slots(tenant_id,context_id,slot,device_id) VALUES($1,$2,$3,$4)',[session.tenantId,session.contextId,i+1,ids[i]]);
   await audit(c,session,'manager.camera_wall.updated','Context',session.contextId,correlationId,{cameraCount:selected.length});
  });send(res,200,await managerCameraRows(session),correlationId);return true;
 }
 const localGrantMatch=/^\/v1\/manager\/camera-wall\/([0-9a-f-]{36})\/local-grant$/i.exec(pathName);
 if(localGrantMatch){
  if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');sameOrigin(req);
  rateLimit(`local-camera-grant:${session.userId}`,120,60000);
  const cameraId=localGrantMatch[1].toLowerCase(),wall=await managerCameraRows(session);
  if(!wall.cameras.some(camera=>camera.id===cameraId))fail(404,'CAMERA_NOT_ON_WALL','Esta câmera não está na videowall.');
  const camera=await withTenant(session,c=>c.query('SELECT condominium_id FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3',[cameraId,session.tenantId,session.contextId])).then(r=>r.rows[0]);if(!camera?.condominium_id)fail(409,'CAMERA_SCOPE','Câmera sem ambiente definido.');
  const now=Date.now();for(const [key,value] of localCameraGrants)if(value.expiresAt<=now)localCameraGrants.delete(key);
  if(localCameraGrants.size>=4096)fail(429,'LOCAL_GRANT_CAPACITY','Aguarde e tente novamente.');
  const grant=token(32),expiresAt=now+30000;
  localCameraGrants.set(tokenHash(grant),{expiresAt,tenantId:session.tenantId,contextId:session.contextId,condominiumId:camera.condominium_id,cameraId,userSessionHash:tokenHash(bearer(req))});
  send(res,201,{grant,expiresAt,condominiumId:camera.condominium_id},correlationId);return true;
 }
 const previewMatch=/^\/v1\/manager\/camera-wall\/([0-9a-f-]{36})\/preview$/i.exec(pathName);
 if(previewMatch){
  if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');sameOrigin(req);requireCapability(session,'condo.cameras.read');await enabledModules(session,'condo.cameras','condo.devices');
  const wall=await managerCameraRows(session),camera=wall.cameras.find(row=>row.id===previewMatch[1]);
  if(!camera)fail(404,'CAMERA_NOT_ON_WALL','Esta câmera não está na videowall.');
  for(const [id,p] of streamPreviews)if(p.wallMode&&p.viewerUserId===session.userId&&p.deviceId===camera.id)stopStreamPreview(id);
  if([...streamPreviews.values()].filter(p=>p.wallMode&&p.viewerUserId===session.userId).length>=8)fail(429,'WALL_CAPACITY','Limite de oito câmeras por sessão.');
  const body=await readJson(req),quality=body?.quality??"sd";if(!["sd","hd"].includes(quality))fail(400,"VALIDATION_ERROR","Qualidade inválida.");
  const preview=await startStreamPreview(camera,{viewerUserId:session.userId,scope:session,wallMode:true,wallQuality:quality});
  send(res,201,{...preview,name:camera.name},correlationId);return true;
 }
 const stopMatch=/^\/v1\/manager\/previews\/([A-Za-z0-9_-]{40,})$/i.exec(pathName);
 if(stopMatch){if(req.method!=='DELETE')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');sameOrigin(req);const preview=streamPreviews.get(stopMatch[1]);if(preview?.viewerUserId!==session.userId||preview?.contextId!==session.contextId)fail(404,'PREVIEW_NOT_FOUND','Prévia não encontrada.');stopStreamPreview(stopMatch[1]);send(res,200,{stopped:true},correlationId);return true;}
 const directOpenMatch=/^\/v1\/manager\/openings\/([0-9a-f-]{36})\/open$/i.exec(pathName);
 if(directOpenMatch){
  if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');sameOrigin(req);requireCapability(session,'condo.access.read');await enabledModules(session,'condo.access');
  const key=req.headers['idempotency-key'];if(!safeIdempotencyKey(key))fail(400,'IDEMPOTENCY_KEY_REQUIRED','Chave de operação obrigatória.');
  const pointId=directOpenMatch[1];
  const existing=await withTenant(session,c=>c.query('SELECT id,state,access_point_id FROM community.manager_open_attempts WHERE tenant_id=$1 AND context_id=$2 AND user_id=$3 AND idempotency_key=$4',[session.tenantId,session.contextId,session.userId,key])).then(r=>r.rows[0]);
  if(existing){if(existing.access_point_id!==pointId)fail(409,'IDEMPOTENCY_CONFLICT','Chave já utilizada para outra porta.');send(res,200,{attemptId:existing.id,state:existing.state},correlationId);return true;}
  rateLimit('manager-open:'+session.userId,4,30000);
  const body=await readJson(req).catch(()=>({}));const address=Number(body?.address),output=Number(body?.output);
  const prepared=await withTenant(session,async c=>{
   const point=(await c.query("SELECT p.id,p.name,p.device_id,p.camera_device_id,p.door_number,p.mip_device_address,p.status,p.opening_enabled,d.profile_id,d.integration_protocol,d.api_scheme,d.api_port,d.ip_address FROM community.access_points p JOIN ops.devices d ON d.id=p.device_id AND d.tenant_id=p.tenant_id AND d.context_id=p.context_id WHERE p.id=$1 AND p.tenant_id=$2 AND p.context_id=$3 FOR UPDATE OF p",[pointId,session.tenantId,session.contextId])).rows[0];
   if(!point||point.status!=='active'||!point.opening_enabled)fail(409,'OPENING_NOT_CONFIGURED','Abertura não está habilitada para este acionamento.');
   const profile=deviceProfileById(point.profile_id);if(!['hikvision-isapi','intelbras-biot-cgi','intelbras-mip1000'].includes(point.integration_protocol)||profile?.status!=='ready'||!profile.features?.includes('door-control'))fail(409,'DEVICE_NOT_HOMOLOGATED','Controladora não homologada para abertura remota.');
   const previous=(await c.query('SELECT id,state FROM community.manager_open_attempts WHERE tenant_id=$1 AND context_id=$2 AND user_id=$3 AND idempotency_key=$4',[session.tenantId,session.contextId,session.userId,key])).rows[0];if(previous)return {...previous,replayed:true};
   const recent=(await c.query("SELECT id FROM (SELECT id,created_at FROM community.manager_open_attempts WHERE tenant_id=$1 AND context_id=$2 AND access_point_id=$3 UNION ALL SELECT id,created_at FROM community.remote_open_attempts WHERE tenant_id=$1 AND context_id=$2 AND access_point_id=$3) a WHERE created_at>now()-interval '2 seconds' LIMIT 1",[session.tenantId,session.contextId,pointId])).rows[0];if(recent)fail(429,'OPENING_COOLDOWN','Aguarde antes de nova abertura.');
   const id=randomUUID();await c.query("INSERT INTO community.manager_open_attempts(id,tenant_id,context_id,user_id,access_point_id,idempotency_key,state,correlation_id) VALUES($1,$2,$3,$4,$5,$6,'pending',$7)",[id,session.tenantId,session.contextId,session.userId,pointId,key,correlationId]);
   await audit(c,session,'manager.opening.requested','CommunityAccessPoint',pointId,correlationId,{attemptId:id,direct:true,address,output});return {id,point};
  });
  if(prepared.replayed){send(res,200,{attemptId:prepared.id,state:prepared.state},correlationId);return true;}
  const target=(Number.isInteger(address)&&address>=1&&Number.isInteger(output)&&output>=1)?{...prepared.point,mip_device_address:address,door_number:output}:prepared.point;
  const state=await hikvisionRemoteOpen(target,session);
  await withTenant(session,async c=>{await c.query("UPDATE community.manager_open_attempts SET state=$1,completed_at=now() WHERE id=$2 AND tenant_id=$3 AND context_id=$4 AND state='pending'",[state,prepared.id,session.tenantId,session.contextId]);await audit(c,session,'manager.opening.result','CommunityAccessPoint',pointId,correlationId,{attemptId:prepared.id,state});});
  send(res,200,{attemptId:prepared.id,state},correlationId);return true;
 }
 const openMatch=/^\/v1\/manager\/openings\/([0-9a-f-]{36})\/activate$/i.exec(pathName);
 if(openMatch){
  if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');sameOrigin(req);requireCapability(session,'condo.access.read');await enabledModules(session,'condo.access');
  const key=req.headers['idempotency-key'];if(!safeIdempotencyKey(key))fail(400,'IDEMPOTENCY_KEY_REQUIRED','Chave de operação obrigatória.');
  const pointId=openMatch[1];
  const existing=await withTenant(session,c=>c.query('SELECT id,state,access_point_id FROM community.manager_open_attempts WHERE tenant_id=$1 AND context_id=$2 AND user_id=$3 AND idempotency_key=$4',[session.tenantId,session.contextId,session.userId,key])).then(r=>r.rows[0]);
  if(existing){if(existing.access_point_id!==pointId)fail(409,'IDEMPOTENCY_CONFLICT','Chave já utilizada para outra porta.');send(res,200,{attemptId:existing.id,state:existing.state},correlationId);return true;}
  rateLimit('manager-open:'+session.userId,4,30000);
  const body=await readJson(req),preview=streamPreviews.get(body?.previewId);
  if(preview&&!preview.seenLive)await previewStatus(preview);
  if(!preview||!preview.wallMode||preview.viewerUserId!==session.userId||preview.contextId!==session.contextId||preview.expiresAt<=Date.now()||!preview.seenLive)fail(409,'VIDEO_NOT_VIEWED','Veja a câmera desta porta antes de solicitar abertura.');
  const prepared=await withTenant(session,async c=>{
   const point=(await c.query("SELECT p.id,p.name,p.device_id,p.camera_device_id,p.door_number,p.mip_device_address,p.status,p.opening_enabled,d.profile_id,d.integration_protocol,d.api_scheme,d.api_port,d.ip_address FROM community.access_points p JOIN ops.devices d ON d.id=p.device_id AND d.tenant_id=p.tenant_id AND d.context_id=p.context_id WHERE p.id=$1 AND p.tenant_id=$2 AND p.context_id=$3 FOR UPDATE OF p",[pointId,session.tenantId,session.contextId])).rows[0];
   if(!point||point.camera_device_id!==preview.deviceId||point.status!=='active'||!point.opening_enabled)fail(409,'OPENING_NOT_CONFIGURED','Abertura não está habilitada para esta câmera.');
   const profile=deviceProfileById(point.profile_id);if(!['hikvision-isapi','intelbras-biot-cgi','intelbras-mip1000'].includes(point.integration_protocol)||profile?.status!=='ready'||!profile.features?.includes('door-control'))fail(409,'DEVICE_NOT_HOMOLOGATED','Controladora não homologada para abertura remota.');
   const previous=(await c.query('SELECT id,state FROM community.manager_open_attempts WHERE tenant_id=$1 AND context_id=$2 AND user_id=$3 AND idempotency_key=$4',[session.tenantId,session.contextId,session.userId,key])).rows[0];if(previous)return {...previous,replayed:true};
   const recent=(await c.query("SELECT id FROM (SELECT id,created_at FROM community.manager_open_attempts WHERE tenant_id=$1 AND context_id=$2 AND access_point_id=$3 UNION ALL SELECT id,created_at FROM community.remote_open_attempts WHERE tenant_id=$1 AND context_id=$2 AND access_point_id=$3) a WHERE created_at>now()-interval '2 seconds' LIMIT 1",[session.tenantId,session.contextId,pointId])).rows[0];if(recent)fail(429,'OPENING_COOLDOWN','Aguarde antes de nova abertura.');
   const id=randomUUID();await c.query("INSERT INTO community.manager_open_attempts(id,tenant_id,context_id,user_id,access_point_id,idempotency_key,state,correlation_id) VALUES($1,$2,$3,$4,$5,$6,'pending',$7)",[id,session.tenantId,session.contextId,session.userId,pointId,key,correlationId]);
   await audit(c,session,'manager.opening.requested','CommunityAccessPoint',pointId,correlationId,{attemptId:id,cameraId:preview.deviceId});return {id,point};
  });
  if(prepared.replayed){send(res,200,{attemptId:prepared.id,state:prepared.state},correlationId);return true;}
  const state=await hikvisionRemoteOpen(prepared.point,session);
  await withTenant(session,async c=>{await c.query("UPDATE community.manager_open_attempts SET state=$1,completed_at=now() WHERE id=$2 AND tenant_id=$3 AND context_id=$4 AND state='pending'",[state,prepared.id,session.tenantId,session.contextId]);await audit(c,session,'manager.opening.result','CommunityAccessPoint',pointId,correlationId,{attemptId:prepared.id,state});});
  send(res,200,{attemptId:prepared.id,state},correlationId);return true;
 }
 if(pathName==='/v1/manager/video-incidents'){
  if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  const limit=Math.min(100,Math.max(1,Number(url.searchParams.get('limit'))||40));
  const result=await withTenant(session,c=>c.query(`SELECT i.id,i.rule_id,i.device_id,i.kind,i.subject_type,i.confidence,i.observed_at,i.status,COALESCE((i.metadata->>'occurrenceCount')::int,1) AS occurrence_count,i.evidence_jpeg IS NOT NULL AS has_evidence,r.name AS rule_name,COALESCE(r.severity,'medium') AS severity,d.name AS camera_name FROM ops.video_intelligence_incidents i LEFT JOIN ops.video_intelligence_rules r ON r.id=i.rule_id AND r.tenant_id=i.tenant_id AND r.context_id=i.context_id LEFT JOIN ops.devices d ON d.id=i.device_id AND d.tenant_id=i.tenant_id AND d.context_id=i.context_id WHERE i.tenant_id=$1 AND i.context_id=$2 ORDER BY i.observed_at DESC LIMIT $3`,[session.tenantId,session.contextId,limit]));
  send(res,200,{items:result.rows},correlationId);return true;
 }
 if(pathName==='/v1/manager/overview'){
  if(req.method!=='GET')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');
  const [wall,summary,facialEvents,reservations,visitors,openings,accessTrend]=await Promise.all([
   managerCameraRows(session),
   withTenant(session,c=>c.query(`SELECT
    (SELECT count(*)::int FROM ops.devices WHERE tenant_id=$1 AND context_id=$2) AS devices,
    (SELECT count(*)::int FROM ops.devices d JOIN ops.device_monitor_state m ON m.device_id=d.id AND m.tenant_id=d.tenant_id AND m.context_id=d.context_id WHERE d.tenant_id=$1 AND d.context_id=$2 AND d.status='online' AND m.checked_at>now()-interval '90 seconds') AS online,
    (SELECT count(*)::int FROM ops.devices d JOIN ops.device_monitor_state m ON m.device_id=d.id AND m.tenant_id=d.tenant_id AND m.context_id=d.context_id WHERE d.tenant_id=$1 AND d.context_id=$2 AND d.status='offline' AND m.checked_at>now()-interval '90 seconds') AS offline,
    (SELECT count(*)::int FROM community.visits WHERE tenant_id=$1 AND context_id=$2 AND starts_at<now()+interval '1 day' AND ends_at>now() AND status NOT IN ('cancelled','expired')) AS visitors_next_day,
    (SELECT count(*)::int FROM community.reservations WHERE tenant_id=$1 AND context_id=$2 AND starts_at<now()+interval '1 day' AND ends_at>now() AND status NOT IN ('cancelled','rejected')) AS reservations_next_day,
    (SELECT count(*)::int FROM cowork.bookings WHERE tenant_id=$1 AND context_id=$2 AND lower(period)<now()+interval '1 day' AND upper(period)>now() AND status NOT IN ('cancelled','expired','rejected')) AS cowork_next_day`,[session.tenantId,session.contextId])).then(r=>r.rows[0]),
   withTenant(session,c=>c.query('SELECT e.device_id,e.occurred_at,coalesce(p.name,e.person_name) AS person_name,e.employee_no,e.major,e.minor,e.source,e.access_method,e.access_result,e.access_door,e.access_direction,e.reader_id,e.failure_code,e.device_user_id,d.name AS device_name FROM ops.manager_access_events e JOIN ops.devices d ON d.id=e.device_id AND d.tenant_id=e.tenant_id AND d.context_id=e.context_id LEFT JOIN ops.people p ON p.tenant_id=e.tenant_id AND p.context_id=e.context_id AND p.external_reference=e.employee_no WHERE e.tenant_id=$1 AND e.context_id=$2 AND (e.source=\'intelbras\' OR e.minor IN (75,76,77,78)) ORDER BY e.occurred_at DESC LIMIT 12',[session.tenantId,session.contextId])).then(r=>resolveManagerEventNames(session,r.rows)),
   withTenant(session,c=>c.query(`SELECT * FROM (SELECT r.id,r.starts_at,r.ends_at,r.status,p.name AS person_name,'community' AS source FROM community.reservations r LEFT JOIN ops.people p ON p.id=r.person_id AND p.tenant_id=r.tenant_id AND p.context_id=r.context_id WHERE r.tenant_id=$1 AND r.context_id=$2 AND r.ends_at>now()-interval '1 day' UNION ALL SELECT b.id,lower(b.period) AS starts_at,upper(b.period) AS ends_at,b.status,b.contact_name AS person_name,'cowork' AS source FROM cowork.bookings b WHERE b.tenant_id=$1 AND b.context_id=$2 AND upper(b.period)>now()-interval '1 day') q ORDER BY starts_at LIMIT 8`,[session.tenantId,session.contextId])).then(r=>r.rows),
   withTenant(session,c=>c.query('SELECT v.id,v.visitor_name,v.starts_at,v.ends_at,v.status,p.name AS responsible_name FROM community.visits v LEFT JOIN ops.people p ON p.id=v.responsible_person_id AND p.tenant_id=v.tenant_id AND p.context_id=v.context_id WHERE v.tenant_id=$1 AND v.context_id=$2 AND v.ends_at>now()-interval \'1 day\' ORDER BY v.starts_at LIMIT 8',[session.tenantId,session.contextId])).then(r=>r.rows),
   withTenant(session,c=>c.query("SELECT a.created_at,a.state,concat(p.name,' · ',coalesce(d.name,'Equipamento não informado'),' · saída ',p.door_number) AS point_name FROM community.manager_open_attempts a JOIN community.access_points p ON p.id=a.access_point_id AND p.tenant_id=a.tenant_id AND p.context_id=a.context_id LEFT JOIN ops.devices d ON d.id=p.device_id AND d.tenant_id=p.tenant_id AND d.context_id=p.context_id WHERE a.tenant_id=$1 AND a.context_id=$2 ORDER BY a.created_at DESC LIMIT 5",[session.tenantId,session.contextId])).then(r=>r.rows),
   withTenant(session,c=>c.query("SELECT date_trunc('day',occurred_at AT TIME ZONE 'America/Sao_Paulo')::date AS day,count(*)::int AS total FROM ops.manager_access_events WHERE tenant_id=$1 AND context_id=$2 AND occurred_at>now()-interval '7 days' GROUP BY 1 ORDER BY 1",[session.tenantId,session.contextId])).then(r=>r.rows)
  ]);
  const readers=await withTenant(session,c=>c.query("SELECT d.id,d.name,d.status,d.integration_protocol,c.next_offset,c.history_complete,c.updated_at AS history_updated_at FROM ops.devices d LEFT JOIN ops.intelbras_access_cursors c ON c.tenant_id=d.tenant_id AND c.context_id=d.context_id AND c.device_id=d.id WHERE d.tenant_id=$1 AND d.context_id=$2 AND d.kind IN ('facial','access-control') ORDER BY d.name",[session.tenantId,session.contextId])).then(r=>r.rows.map(row=>({...row,poll:facialPollState.get(session.contextId+':'+row.id)||null})));
  const activity=await withTenant(session,c=>c.query(`SELECT * FROM (
 SELECT e.occurred_at AS at,d.id AS equipment_id,d.name AS equipment,coalesce(e.payload->>'deviceName','Dispositivo MIP') AS component,e.payload->>'action' AS action,e.payload->>'person' AS actor,e.payload->>'method' AS method,e.payload->>'result' AS result,'MIP' AS origin FROM ops.mip_access_events e JOIN ops.devices d ON d.id=e.device_id AND d.tenant_id=e.tenant_id AND d.context_id=e.context_id WHERE e.tenant_id=$1 AND e.context_id=$2
 UNION ALL
 SELECT e.occurred_at,d.id,d.name,'Leitor de acesso',coalesce((SELECT string_agg(p.name,', ') FROM community.access_points p WHERE p.tenant_id=e.tenant_id AND p.context_id=e.context_id AND p.device_id=e.device_id AND p.door_number=e.access_door),CASE WHEN e.access_door IS NULL THEN 'Saída não informada' ELSE 'Porta informada pelo leitor: '||e.access_door END),coalesce(nullif(e.person_name,''),nullif(e.employee_no,''),'Responsável não informado pelo equipamento'),CASE WHEN e.source='hikvision' THEN 'Facial' WHEN e.access_method=15 THEN 'Facial' WHEN e.access_method=1 THEN 'Cartão' WHEN e.access_method=0 THEN 'Senha' WHEN e.access_method=6 THEN 'Digital' ELSE 'Método '||coalesce(e.access_method::text,'não informado') END,coalesce(e.access_result,CASE WHEN e.minor IN (75,77) THEN 'success' WHEN e.minor IN (76,78) THEN 'denied' ELSE 'Não informado' END),'Leitor' FROM ops.manager_access_events e JOIN ops.devices d ON d.id=e.device_id AND d.tenant_id=e.tenant_id AND d.context_id=e.context_id WHERE e.tenant_id=$1 AND e.context_id=$2
 UNION ALL
 SELECT a.created_at,d.id,coalesce(d.name,'Equipamento não disponível'),'Saída '||p.door_number,p.name,coalesce(core.access_actor_name(a.user_id),'Usuário não disponível'),'Comando pelo painel',a.state,'Gestor' FROM community.manager_open_attempts a JOIN community.access_points p ON p.id=a.access_point_id AND p.tenant_id=a.tenant_id AND p.context_id=a.context_id LEFT JOIN ops.devices d ON d.id=p.device_id AND d.tenant_id=p.tenant_id AND d.context_id=p.context_id WHERE a.tenant_id=$1 AND a.context_id=$2
 UNION ALL
 SELECT a.created_at,d.id,coalesce(d.name,'Equipamento não disponível'),'Saída '||p.door_number,p.name,coalesce(person.name,core.access_actor_name(a.user_id),'Usuário não disponível'),'Comando pelo portal',a.state,'Morador' FROM community.remote_open_attempts a JOIN community.access_points p ON p.id=a.access_point_id AND p.tenant_id=a.tenant_id AND p.context_id=a.context_id LEFT JOIN ops.devices d ON d.id=p.device_id AND d.tenant_id=p.tenant_id AND d.context_id=p.context_id LEFT JOIN ops.people person ON person.id=a.person_id AND person.tenant_id=a.tenant_id AND person.context_id=a.context_id WHERE a.tenant_id=$1 AND a.context_id=$2
) activity ORDER BY at DESC,equipment_id,origin LIMIT 100
`,[session.tenantId,session.contextId])).then(r=>r.rows);
  const mipState=await withTenant(session,c=>c.query('SELECT device_id,checked_at,error FROM ops.mip_access_state WHERE tenant_id=$1 AND context_id=$2',[session.tenantId,session.contextId])).then(r=>r.rows);

  const accessPoints=await withTenant(session,c=>c.query("SELECT p.id,p.name,p.door_number,p.status,p.opening_enabled,p.camera_device_id,p.device_id,d.name AS device_name,d.integration_protocol,d.profile_id,(SELECT ms.devices FROM ops.mip_access_state ms WHERE ms.device_id=d.id AND ms.tenant_id=d.tenant_id AND ms.context_id=d.context_id) AS mip_devices FROM community.access_points p JOIN ops.devices d ON d.id=p.device_id AND d.tenant_id=p.tenant_id AND d.context_id=p.context_id WHERE p.tenant_id=$1 AND p.context_id=$2 AND p.status='active' ORDER BY p.name",[session.tenantId,session.contextId])).then(r=>r.rows);

  const lprPlates=await withTenant(session,c=>c.query(`SELECT e.plate,round(e.confidence::numeric,3)::float AS confidence,e.observed_at,d.name AS camera,EXISTS(SELECT 1 FROM community.registered_vehicles v WHERE v.tenant_id=$1 AND v.context_id=$2 AND upper(regexp_replace(v.plate,'[^A-Z0-9]','','g'))=upper(e.plate) AND v.enabled IS NOT FALSE) AS authorized FROM ops.video_lpr_events e JOIN ops.devices d ON d.id=e.device_id AND d.tenant_id=e.tenant_id AND d.context_id=e.context_id WHERE e.tenant_id=$1 AND e.context_id=$2 ORDER BY e.observed_at DESC LIMIT 8`,[session.tenantId,session.contextId])).then(r=>r.rows);
  const plateRuns=await withTenant(session,c=>c.query('SELECT r.plate,round(r.confidence::numeric,3)::float AS confidence,r.state,r.output_number,r.detail,r.observed_at,a.name AS rule FROM community.video_access_automation_runs r LEFT JOIN community.video_access_automations a ON a.id=r.automation_id AND a.tenant_id=r.tenant_id AND a.context_id=r.context_id WHERE r.tenant_id=$1 AND r.context_id=$2 ORDER BY r.observed_at DESC LIMIT 8',[session.tenantId,session.contextId])).then(r=>r.rows);
  send(res,200,{sampledAt:new Date().toISOString(),summary,activity,mipState,lprPlates,plateRuns,accessPoints,cameras:wall.cameras,availableCameras:wall.availableCameras,facialEvents,readers,reservations,visitors,openings,accessTrend},correlationId);return true;
 }
 return false;
}

const handlePersonProfile=personProfileHandler({withTenant,readJson,send,fail,idempotent,randomUUID,audit,sameOrigin,requireCapability,hashPassword});
async function handleLocalCameraAgent(req,res,url,correlationId){
 if(url.pathname!=='/v1/local-camera/source')return false;
 if(req.method!=='POST')fail(405,'METHOD_NOT_ALLOWED','Método não permitido.');sameOrigin(req);
 const secret=bearer(req);if(!secret)fail(401,'AUTH_REQUIRED','Credencial do computador obrigatória.');
 rateLimit(`local-camera-auth:${clientIp(req)}`,240,60000);
 const found=await query('SELECT * FROM core.get_local_camera_agent($1)',[tokenHash(secret)]);
 if(found.rowCount!==1)fail(401,'AGENT_DENIED','Computador não autorizado ou revogado.');
 const agent=found.rows[0],grantHeader=req.headers['x-nodeos-grant'];
 const grantMatch=typeof grantHeader==='string'?/^Bearer ([A-Za-z0-9_-]{40,})$/.exec(grantHeader):null;
 const body=await readJson(req),id=body?.cameraId;if(!safeUuid(id))fail(400,'VALIDATION_ERROR','Câmera inválida.');
 const grantKey=grantMatch?tokenHash(grantMatch[1]):'',grant=consumeLocalCameraGrant(localCameraGrants,grantKey,agent,id);
 if(!grant)fail(403,'LOCAL_GRANT_DENIED','Autorização local inválida ou expirada.');
 const sessions=await query("SELECT * FROM core.get_session($1, 'access')",[grant.userSessionHash]);
 if(sessions.rowCount!==1)fail(401,'SESSION_INVALID','Sessão inválida ou expirada.');
 const row=sessions.rows[0],viewer={sessionId:row.session_id,tenantId:row.tenant_id,contextId:row.context_id,userId:row.user_id,role:row.role,user:await enrichedUser(row)};
 if(viewer.tenantId!==agent.tenant_id||viewer.contextId!==agent.context_id||viewer.user.contextKind!=='organization'||!['owner','admin','operator'].includes(viewer.role))fail(403,'CAMERA_SCOPE','Este computador não pertence ao ambiente selecionado.');
 requireCapability(viewer,'overview.read');await enabledModules(viewer,'condo.devices');
 const wall=await managerCameraRows(viewer);if(!wall.cameras.some(camera=>camera.id===id))fail(404,'CAMERA_NOT_ON_WALL','Esta câmera não está na videowall.');
 const device=await withTenant(viewer,async c=>{
  const row=(await c.query(`SELECT d.id,d.name,d.kind,host(d.ip_address) AS ip_address,d.api_scheme,d.api_port,d.profile_id,t.remote_subnet,host(t.router_ip) AS router_ip FROM ops.devices d JOIN LATERAL (SELECT remote_subnet,router_ip FROM ops.network_tunnels WHERE tenant_id=d.tenant_id AND context_id=d.context_id AND condominium_id=d.condominium_id ORDER BY created_at DESC LIMIT 1) t ON true WHERE d.id=$1 AND d.tenant_id=$2 AND d.context_id=$3 AND d.condominium_id=$4 AND d.kind IN ('camera','nvr')`,[id,viewer.tenantId,viewer.contextId,agent.condominium_id])).rows[0];
  if(!row||!row.ip_address)fail(404,'CAMERA_NOT_FOUND','Câmera não disponível neste ambiente.');
  const range=validateRemoteNetwork(row.remote_subnet,row.router_ip);validateDeviceAddress(row.ip_address,range,row.router_ip);
  const alive=await c.query('UPDATE ops.local_camera_agents SET last_seen_at=now() WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND revoked_at IS NULL RETURNING id',[agent.agent_id,viewer.tenantId,viewer.contextId]);
  if(!alive.rowCount)fail(401,'AGENT_DENIED','Computador não autorizado ou revogado.');
  await audit(c,viewer,'local_camera.preview_requested','Device',id,correlationId,{agentId:agent.agent_id});return row;
 });
 const profile=deviceProfileById(device.profile_id);if(profile?.status!=='ready'||!profile.features?.includes('live-stream'))fail(409,'CAMERA_PROFILE','Câmera sem transmissão homologada.');
 const creds=await decryptDeviceSecret(device.id);if(!creds.username||!creds.password)fail(409,'STREAM_CREDENTIALS_REQUIRED','Cadastre as credenciais da câmera.');
 const streamPath=await recorderStreamPath(device,viewer,profile.streamPath||'cam/realmonitor?channel=1&subtype=0');
 const port=Number(profile.rtspPort||(device.api_scheme==='rtsp'?device.api_port:554))||554;
 if(!Number.isInteger(port)||port<1||port>65535||typeof streamPath!=='string'||streamPath.length>300||/[\r\n]/.test(streamPath))fail(409,'CAMERA_PROFILE','Configuração da câmera inválida.');
 send(res,200,{name:device.name,address:device.ip_address,port,streamPath,username:creds.username,password:creds.password},correlationId,{'cache-control':'no-store'});return true;
}

async function handleVideoAgent(req,res,url,correlationId){
 if(!['/v1/video-agent/cameras','/v1/video-agent/events','/v1/video-agent/telemetry','/v1/video-agent/intelligence/config','/v1/video-agent/intelligence/incidents','/v1/video-agent/sources/lease'].includes(url.pathname))return false;
 const secret=bearer(req);if(!secret)fail(401,'AUTH_REQUIRED','Credencial do processador obrigatória');
 rateLimit(`lpr-agent-auth:${clientIp(req)}`,300,60000);
 const found=await query('SELECT * FROM core.get_video_lpr_agent($1)',[tokenHash(secret)]);if(found.rowCount!==1)fail(401,'AGENT_DENIED','Credencial inválida ou revogada');
 const agent=found.rows[0];const session={tenantId:agent.tenant_id,contextId:agent.context_id,condominiumId:agent.condominium_id,userId:agent.user_id,role:'admin',user:{contextKind:'organization'},auditOrigin:'video-agent'};
 if(url.pathname==='/v1/video-agent/telemetry'&&req.method==='POST'){
  sameOrigin(req);await enabledModules(session,'condo.management','condo.devices');let payload;try{payload=validateLprTelemetry(await readJson(req));}catch{fail(400,'VALIDATION_ERROR','Telemetria inválida');}
  for(const [id,item] of lprTelemetry)if(Date.now()-item.at>300000)lprTelemetry.delete(id);
  if(lprTelemetry.size>=100&&!lprTelemetry.has(agent.agent_id))fail(429,'TELEMETRY_CAPACITY','Limite de processadores atingido');
  await withTenant(session,async c=>{
   for(const camera of payload.worker.cameras){
    for(const p of camera.parking||[]){
     if(!p.revision||Number.isNaN(Date.parse(p.revision)))continue;
     const rule=await c.query("SELECT id,name,severity FROM ops.video_intelligence_rules WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 AND device_id=$5 AND type='parking_occupancy' AND enabled AND date_trunc('milliseconds',updated_at)=$6::timestamptz FOR UPDATE",[p.ruleId,session.tenantId,session.contextId,agent.condominium_id,camera.id,p.revision]);
     if(!rule.rowCount)continue;
     const state=camera.state==='processing'&&camera.lastFrameAgeSeconds!==null&&camera.lastFrameAgeSeconds<=30?p.state:'unknown';
     const latest=await c.query('SELECT state,observed_at,revision FROM ops.parking_observations WHERE tenant_id=$1 AND context_id=$2 AND condominium_id=$3 AND rule_id=$4 ORDER BY observed_at DESC,id DESC LIMIT 1',[session.tenantId,session.contextId,agent.condominium_id,p.ruleId]);
     if(!latest.rowCount||latest.rows[0].state!==state||Date.now()-new Date(latest.rows[0].observed_at).getTime()>=25000){
      const inserted=await c.query('INSERT INTO ops.parking_observations (tenant_id,context_id,condominium_id,rule_id,device_id,state,revision) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,observed_at',[session.tenantId,session.contextId,agent.condominium_id,p.ruleId,camera.id,state,p.revision]);
      const previous=latest.rows[0];
      const event=parkingTransition(previous?{state:previous.state,revision:new Date(previous.revision).toISOString(),observedAt:new Date(previous.observed_at).toISOString()}:null,{state,revision:new Date(p.revision).toISOString(),observedAt:new Date(inserted.rows[0].observed_at).toISOString()});
      if(event)await storeAlert(c,session,{...event,severity:rule.rows[0].severity,sourceKey:'parking:'+inserted.rows[0].id,detail:rule.rows[0].name,targetType:'parking',targetId:p.ruleId,condominiumId:agent.condominium_id,occurredAt:inserted.rows[0].observed_at});
     }
    }
   }
  });
  lprTelemetry.set(agent.agent_id,{at:Date.now(),payload});send(res,200,{ok:true},correlationId);return true;
 }

 if(url.pathname==='/v1/video-agent/sources/lease'&&['POST','DELETE'].includes(req.method)){
  sameOrigin(req);await enabledModules(session,'condo.management','condo.devices');const body=await readJson(req);
  const camera=body?.cameraId;if(!safeUuid(camera))fail(400,'VALIDATION_ERROR','Câmera inválida.');
  const leaseId='analysis:'+agent.agent_id+':'+camera;
  if(req.method==='DELETE'){send(res,200,{released:await recorderSources.release(leaseId)},correlationId);return true;}
  let info;try{info=await recorderSources.lookup(session,camera);}catch(error){if(error.code==='42501')fail(403,'AGENT_SCOPE','Processador sem acesso a este ambiente.');throw error;}
  if(!info||info.spaceId!==agent.condominium_id)fail(404,'CAMERA_NOT_FOUND','Câmera não disponível para este processador.');
  const assigned=await withTenant(session,async c=>(await c.query("SELECT 1 FROM ops.devices d LEFT JOIN ops.video_lpr_selection s ON s.tenant_id=d.tenant_id AND s.context_id=d.context_id AND s.condominium_id=d.condominium_id AND s.device_id=d.id WHERE d.id=$1 AND d.tenant_id=$2 AND d.context_id=$3 AND d.condominium_id=$4 AND (COALESCE(s.selected,false) OR EXISTS(SELECT 1 FROM ops.video_intelligence_rules r WHERE r.device_id=d.id AND r.enabled AND r.tenant_id=d.tenant_id AND r.context_id=d.context_id))",[camera,session.tenantId,session.contextId,agent.condominium_id])).rowCount);
  if(!assigned)fail(409,'ANALYSIS_NOT_CONFIGURED','Ative a inteligência desta câmera antes de solicitar o vídeo.');
  const lease=await recorderSources.acquire(session,info,'main',{id:leaseId,kind:'analysis',base:process.env.NODUOS_VIDEO_AGENT_SOURCE_BASE||undefined});
  send(res,200,{leaseId:lease.leaseId,cameraId:camera,url:lease.url.replace(/\/\/[^@/]*@/,'//'),quality:'main',transport:'autoregister',expiresAt:new Date(lease.expiresAt).toISOString(),renewAfterSeconds:120},correlationId,{'cache-control':'no-store'});return true;
 }
 if(url.pathname==='/v1/video-agent/cameras'&&req.method==='GET'){
  await enabledModules(session,'condo.management','condo.devices');
  if(url.searchParams.get('capabilities')==='independent-rules-v1'){
   const result=await withTenant(session,async c=>{const alive=await c.query('UPDATE ops.video_lpr_agents SET last_seen_at=now() WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND revoked_at IS NULL',[agent.agent_id,session.tenantId,session.contextId]);if(!alive.rowCount)fail(401,'AGENT_DENIED','Credencial inválida ou revogada');return c.query("SELECT d.id,s.region,s.settings,COALESCE(s.selected,false) AS lpr_enabled,(SELECT m.transport FROM ops.recorder_channel_cameras m WHERE m.camera_id=d.id) AS transport FROM ops.devices d LEFT JOIN ops.video_lpr_selection s ON s.tenant_id=d.tenant_id AND s.context_id=d.context_id AND s.condominium_id=d.condominium_id AND s.device_id=d.id WHERE d.tenant_id=$1 AND d.context_id=$2 AND d.condominium_id=$3 AND d.kind='camera' AND NOT EXISTS(SELECT 1 FROM ops.recorder_channel_cameras m WHERE m.camera_id=d.id AND NOT m.enabled) AND (COALESCE(s.selected,false) OR EXISTS (SELECT 1 FROM ops.video_intelligence_rules r WHERE r.tenant_id=d.tenant_id AND r.context_id=d.context_id AND r.condominium_id=d.condominium_id AND r.device_id=d.id AND r.enabled)) ORDER BY d.id",[session.tenantId,session.contextId,agent.condominium_id]);});
   send(res,200,{items:result.rows.map(item=>({id:item.id,selected:true,lprEnabled:item.lpr_enabled,region:item.region,settings:item.settings,transport:item.transport||'ip'})),serverTime:new Date().toISOString()},correlationId);return true;
  }
  const result=await withTenant(session,async c=>{const alive=await c.query('UPDATE ops.video_lpr_agents SET last_seen_at=now() WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND revoked_at IS NULL',[agent.agent_id,session.tenantId,session.contextId]);if(!alive.rowCount)fail(401,'AGENT_DENIED','Credencial inválida ou revogada');return c.query("SELECT d.id,s.region,s.settings,(SELECT m.transport FROM ops.recorder_channel_cameras m WHERE m.camera_id=d.id) AS transport FROM ops.video_lpr_selection s JOIN ops.devices d ON d.id=s.device_id AND d.tenant_id=s.tenant_id AND d.context_id=s.context_id AND d.condominium_id=s.condominium_id WHERE s.tenant_id=$1 AND s.context_id=$2 AND s.condominium_id=$3 AND s.selected AND d.kind='camera' AND NOT EXISTS(SELECT 1 FROM ops.recorder_channel_cameras m WHERE m.camera_id=d.id AND NOT m.enabled) ORDER BY d.id",[session.tenantId,session.contextId,agent.condominium_id]);});
  send(res,200,{items:result.rows.map(item=>({id:item.id,selected:true,region:item.region,settings:item.settings,transport:item.transport||'ip'})),serverTime:new Date().toISOString()},correlationId);return true;
 }
 if(url.pathname==='/v1/video-agent/intelligence/config'&&req.method==='GET'){
  await enabledModules(session,'condo.management','condo.devices');
  if(url.searchParams.get('capabilities')==='independent-rules-v1'){
   const result=await withTenant(session,async c=>{const alive=await c.query('UPDATE ops.video_lpr_agents SET last_seen_at=now() WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND revoked_at IS NULL',[agent.agent_id,session.tenantId,session.contextId]);if(!alive.rowCount)fail(401,'AGENT_DENIED','Credencial inválida ou revogada');return c.query('SELECT r.id,r.device_id,r.type,r.name,r.severity,r.cooldown_seconds,r.schedule,r.configuration,r.updated_at FROM ops.video_intelligence_rules r JOIN ops.devices d ON d.id=r.device_id AND d.tenant_id=r.tenant_id AND d.context_id=r.context_id AND d.condominium_id=r.condominium_id WHERE r.tenant_id=$1 AND r.context_id=$2 AND r.condominium_id=$3 AND r.enabled AND d.kind=\'camera\' AND NOT EXISTS(SELECT 1 FROM ops.recorder_channel_cameras m WHERE m.camera_id=d.id AND NOT m.enabled) ORDER BY r.created_at',[session.tenantId,session.contextId,agent.condominium_id]);});
   send(res,200,{items:result.rows.map(item=>({id:item.id,deviceId:item.device_id,type:item.type,name:item.name,severity:item.severity,cooldownSeconds:item.cooldown_seconds,schedule:item.schedule,configuration:item.configuration,updatedAt:item.updated_at}))},correlationId);return true;
  }
  const result=await withTenant(session,async c=>{
   const alive=await c.query('UPDATE ops.video_lpr_agents SET last_seen_at=now() WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND revoked_at IS NULL',[agent.agent_id,session.tenantId,session.contextId]);if(!alive.rowCount)fail(401,'AGENT_DENIED','Credencial inválida ou revogada');
   return c.query("SELECT r.id,r.device_id,r.type,r.name,r.enabled,r.severity,r.cooldown_seconds,r.schedule,r.configuration FROM ops.video_intelligence_rules r JOIN ops.video_lpr_selection s ON s.tenant_id=r.tenant_id AND s.context_id=r.context_id AND s.condominium_id=r.condominium_id AND s.device_id=r.device_id AND s.selected WHERE r.tenant_id=$1 AND r.context_id=$2 AND r.condominium_id=$3 AND r.enabled AND NOT EXISTS(SELECT 1 FROM ops.recorder_channel_cameras m WHERE m.camera_id=r.device_id AND NOT m.enabled) ORDER BY r.created_at",[session.tenantId,session.contextId,agent.condominium_id]);
  });
  send(res,200,{items:result.rows.map(item=>({id:item.id,deviceId:item.device_id,type:item.type,name:item.name,severity:item.severity,cooldownSeconds:item.cooldown_seconds,schedule:item.schedule,configuration:item.configuration}))},correlationId);return true;
 }
 if(url.pathname==='/v1/video-agent/intelligence/incidents'&&req.method==='POST'){
  sameOrigin(req);await enabledModules(session,'condo.management','condo.devices');let incident;try{incident=validateVideoIncident(await readJson(req));}catch(error){fail(400,'VALIDATION_ERROR',error.message)}
  const result=await withTenant(session,async c=>{
   const rule=await c.query("SELECT id,device_id,type,severity,name FROM ops.video_intelligence_rules WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND condominium_id=$4 AND enabled",[incident.ruleId,session.tenantId,session.contextId,agent.condominium_id]);
   if(!rule.rowCount||rule.rows[0].device_id!==incident.deviceId||rule.rows[0].type!==incident.kind)fail(403,'INCIDENT_RULE_DENIED','A regra não está autorizada para esta câmera.');
   // Dedupe estilo Alertmanager (repeat_interval): uma rajada de repeticoes da mesma regra, enquanto o
   // incidente anterior ainda estiver aberto e recente, vira 1 linha so com occurrenceCount, em vez de
   // uma linha nova por deteccao (era assim que uma regra mal calibrada gerava milhares de linhas).
   const collapsed=await c.query(
    `UPDATE ops.video_intelligence_incidents
     SET observed_at=$1,
         metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('occurrenceCount',coalesce((metadata->>'occurrenceCount')::int,1)+1)
     WHERE id=(SELECT id FROM ops.video_intelligence_incidents WHERE tenant_id=$2 AND context_id=$3 AND condominium_id=$4 AND rule_id=$5 AND status IN ('new','acknowledged') AND observed_at>now()-interval '15 minutes' ORDER BY observed_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING id,status,(metadata->>'occurrenceCount')::int AS occurrence_count`,
    [incident.observedAt,session.tenantId,session.contextId,agent.condominium_id,incident.ruleId]);
   if(collapsed.rowCount){
    // Auto-pause (estilo PagerDuty): uma regra que dispara 20x seguidas sem NENHUMA revisão humana
    // (ninguém assumiu/resolveu) provavelmente está mal calibrada, não detectando algo real — pausa
    // sozinha e avisa, em vez de continuar inundando a fila até alguém notar (foi assim que a regra
    // do Quiosque do Mario gerou 3241 incidentes em 4 dias antes de alguém perceber).
    if(collapsed.rows[0].status==='new'&&collapsed.rows[0].occurrence_count===20){
     const paused=await c.query("UPDATE ops.video_intelligence_rules SET enabled=false,updated_at=now() WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND enabled RETURNING name",[incident.ruleId,session.tenantId,session.contextId]);
     if(paused.rowCount){
      await audit(c,session,'video.rule.autopaused','VideoIntelligenceRule',incident.ruleId,correlationId,{reason:'repeated_without_review',occurrenceCount:20});
      await storeAlert(c,session,{type:'video.rule.autopaused',severity:'high',title:'Regra de vídeo pausada automaticamente',detail:'A regra "'+paused.rows[0].name+'" disparou 20 vezes seguidas sem ser assumida ou resolvida e foi pausada automaticamente. Revise a câmera e os limiares antes de reativar.',sourceKey:'rule-autopause:'+incident.ruleId+':'+incident.observedAt.slice(0,10),targetType:'video',targetId:incident.ruleId,condominiumId:agent.condominium_id,occurredAt:incident.observedAt});
     }
    }
    return {id:collapsed.rows[0].id,duplicate:false,collapsed:true};
   }
   const inserted=await c.query("INSERT INTO ops.video_intelligence_incidents(id,tenant_id,context_id,condominium_id,rule_id,device_id,kind,subject_type,confidence,observed_at,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb) ON CONFLICT(id) DO NOTHING RETURNING id",[incident.id,session.tenantId,session.contextId,agent.condominium_id,incident.ruleId,incident.deviceId,incident.kind,incident.subjectType,incident.confidence,incident.observedAt,JSON.stringify({...incident.metadata,occurrenceCount:1})]);
   if(inserted.rowCount){
    await audit(c,session,'video.incident.detected','VideoIntelligenceIncident',incident.id,correlationId,{ruleId:incident.ruleId,deviceId:incident.deviceId,kind:incident.kind});
    const event=incidentAlert({...incident,severity:rule.rows[0].severity});
    if(event)await storeAlert(c,session,{...event,detail:rule.rows[0].name,sourceKey:'incident:'+incident.id,targetType:'video',targetId:incident.id,condominiumId:agent.condominium_id,occurredAt:incident.observedAt});
    captureIncidentEvidence(session,incident.id,incident.deviceId).catch(()=>{});
   }
   return {id:incident.id,duplicate:!inserted.rowCount,collapsed:false};
  });
  if(!result.duplicate&&!result.collapsed){
   try{await evaluateRuleTriggeredAutomations({...session,condominiumId:agent.condominium_id},incident,correlationId);}
   catch(error){log({level:'error',event:'video_rule_automation_evaluation_failed',correlationId,condominiumId:agent.condominium_id,detail:String(error?.message||error).slice(0,240)});}
  }
  send(res,result.duplicate||result.collapsed?200:201,result,correlationId);return true;
 }
 if(url.pathname==='/v1/video-agent/events'&&req.method==='POST'){
  const target=new URL(`/v1/condominiums/${agent.condominium_id}/video-intelligence/events`,'http://localhost');return condominiumOnboarding(req,res,target,session,correlationId);
 }
 fail(405,'METHOD_NOT_ALLOWED','Método não permitido');
}
async function handlePrivate(req, res, url, correlationId) {
  const session = await authenticate(req);
  session.auditOrigin = auditOrigin(req);
  if(session.user.organizationType==='individual_video'){
   if(!individualVideoRouteAllowed(req.method,url.pathname))fail(403,'INDIVIDUAL_VIDEO_ONLY','Seu acesso é exclusivo aos DVRs autorizados e à sua conta.');
   if(session.user.initialPasswordRequired&&!['POST /v1/auth/initial-password','GET /v1/auth/me','POST /v1/auth/logout'].includes(req.method+' '+url.pathname))fail(403,'INITIAL_PASSWORD_REQUIRED','Altere sua senha temporária antes de continuar.');
   if(await videoIndividual(req,res,url,session,correlationId))return;
   if(req.method==='GET'&&url.pathname==='/v1/settings'){const brand=await withTenant(session,async c=>(await c.query('SELECT core.effective_brand() AS data')).rows[0].data);send(res,200,brand,correlationId);return;}
   if(req.method==='GET'&&url.pathname==='/v1/ui/modules'){send(res,200,{items:[]},correlationId);return;}
  }
  if(session.user.organizationType!=='individual_video'&&await recorderAutoregister(req,res,url,session,correlationId))return;
  if(await createAlertChannelsHandler({withTenant,send,fail,sameOrigin,audit,readJson,rateLimit,requireCapability,enabledModules,botUsername:process.env.NODEOS_ALERT_BOT_USERNAME})(req,res,url,session,correlationId))return;
  if(await createNotificationsHandler({withTenant,send,fail,sameOrigin,audit,readJson,publicPushKey:process.env.NODEOS_VAPID_PUBLIC_KEY,requireCapability,enabledModules})(req,res,url,session,correlationId))return;
  if(session.role==='unit_manager'&&session.user.initialPasswordRequired&&!['POST /v1/auth/initial-password','POST /v1/auth/logout','GET /v1/auth/me'].includes(`${req.method} ${url.pathname}`))fail(403,'INITIAL_PASSWORD_REQUIRED','Altere sua senha temporária antes de continuar.');
  if(personVideoRouteAllowed(req.method,url.pathname)&&await personVideo(req,res,url,session,correlationId))return;
  if(session.role==='end_user'&&!videoClientRoutes.has(`${req.method} ${url.pathname}`)){
   const videoClient=await withTenant(session,async c=>(await c.query("SELECT core.portal_self()->'profile'->>'kind' AS kind")).rows[0]?.kind==='dvr_client').catch(()=>false);
   if(videoClient)fail(403,'VIDEO_CLIENT_ONLY','Seu acesso é exclusivo aos DVRs liberados e à sua conta.');
  }
  if(session.role==='end_user'&&!allowsPortalRequest(req.method,url.pathname)&&!((req.method==='GET'&&['/v1/portal/voice','/v1/portal/voice/ice'].includes(url.pathname))||(req.method==='POST'&&url.pathname==='/v1/portal/voice/preference'))&&!(communityEnabled&&allowsCommunityPortalRequest(req.method,url.pathname)))fail(403,'PORTAL_SCOPE_ONLY','Sua conta acessa somente seus próprios dados no portal.');
  if(session.role==='unit_manager'&&!allowsFlatManagerRequest(req.method,url.pathname)&&!allowsFlatOperationsRequest(req.method,url.pathname))fail(403,'FLAT_SCOPE_ONLY','Sua conta acessa somente as unidades administradas.');
  if(session.role==='flat_staff'&&!allowsFlatOperationsRequest(req.method,url.pathname)&&!['GET /v1/auth/me','GET /v1/auth/contexts','POST /v1/auth/context','POST /v1/auth/logout','GET /v1/account','PATCH /v1/account','GET /v1/settings','GET /v1/ui/modules'].includes(`${req.method} ${url.pathname}`))fail(403,'FLAT_STAFF_ONLY','Sua conta acessa somente as tarefas atribuídas.');
  blockManagerStructureWrite(req,url,session);
  if(await handleVoiceDesk(req,res,url,session,correlationId))return;
  if(await handleVoiceContingency(req,res,url,session,correlationId))return;
  if(await handleVoip(req,res,url,session,correlationId))return;
  if(await voiceRouting.portal(req,res,url,session,correlationId))return;
  if(await partnerStructure(req,res,url,session,correlationId))return;
  if(communityEnabled&&await personActions(req,res,url,session,correlationId))return;
  if(communityEnabled&&await unitsOverview(req,res,url,session,correlationId))return;
  if(await handlePersonProfile(req,res,url,session,correlationId))return;
  if(await portal.private(req,res,url,session,correlationId))return;
  if(await managerOverviewHandler(req,res,url,session,correlationId))return;
  if(communityEnabled&&await portalOpeningHandler(req,res,url,session,correlationId))return;
  if(communityEnabled&&await communityPortal(req,res,url,session,correlationId))return;
  if(communityEnabled&&await communityManager(req,res,url,session,correlationId))return;
  if(await handleCommonAreas(req,res,url,session,correlationId))return;
  if(await handleDeliveries(req,res,url,session,correlationId))return;
  if(session.role==='end_user'&&url.pathname==='/v1/ui/modules'){send(res,200,{items:[]},correlationId);return;}
  if(session.role==='end_user'&&url.pathname==='/v1/settings'){
    const data=await withTenant(session,async c=>(await c.query('SELECT core.portal_self() AS data')).rows[0].data);
    send(res,200,data.brand,correlationId);return;
  }
  if(await flatNext.private(req,res,url,session,correlationId))return;
  if(await flat.private(req,res,url,session,correlationId))return;
  if(['unit_manager','flat_staff'].includes(session.role)&&url.pathname==='/v1/ui/modules'){send(res,200,{items:['condo.hospitality']},correlationId);return;}
  if(['unit_manager','flat_staff'].includes(session.role)&&url.pathname==='/v1/settings'){
    const result=await withTenant(session,client=>client.query('SELECT core.effective_brand() AS brand'));
    send(res,200,result.rows[0].brand,correlationId);return;
  }
  if(await coworkBooking.private(req,res,url,session,correlationId))return;
  if(await cowork.private(req,res,url,session,correlationId))return;
  if(await platformFinance(req,res,url,session,correlationId))return;
  if(await accountHandler(req,res,url,session,correlationId,{send,fail,query,readJson,text,sameOrigin,rateLimit,verifyPassword,hashPassword,tokenHash,bearer,refreshCookie}))return;
  if(req.method==="GET"&&url.pathname==="/v1/device-integrations/intelbras"){requireCapability(session,"condo.devices.read");await enabledModules(session,"condo.devices");send(res,200,intelbrasReference,correlationId);return;}
  if(req.method==="GET"&&url.pathname==="/v1/device-profiles"){requireCapability(session,"condo.devices.read");await enabledModules(session,"condo.devices");send(res,200,{items:deviceProfiles},correlationId);return;}
  if(await handleRetirement(req,res,url,session,correlationId))return;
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
  if (key === "POST /v1/auth/logout-others") {
    sameOrigin(req);
    const revoked=await withTenant(session,async(client)=>{
      const result=await client.query("UPDATE core.user_sessions SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL RETURNING id",[session.userId,session.sessionId]);
      await audit(client,session,"auth.sessions.revoked","UserSession",session.sessionId,correlationId,{revokedCount:result.rowCount});
      return result.rowCount;
    });
    send(res,200,{revoked},correlationId);
    return;
  }
  if (key === "GET /v1/master/health") {
    if (session.user.contextKind !== "master" || !["owner","admin"].includes(session.role)) fail(403,"CONTEXT_DENIED","Disponível apenas para o Master.");
    const [platform,operations,nodeos,logs,peerDump,deviceEvents]=await Promise.all([
      withTenant(session,client=>client.query('SELECT core.master_health() AS health')).then(result=>result.rows[0].health),
      withTenant(session,client=>client.query('SELECT core.master_operations() AS operations')).then(result=>result.rows[0].operations),
      localServerSnapshot(),recentServiceLogs(),
      wg(['show',wireguardProfile().interfaceName,'dump']).then(result=>result.stdout).catch(()=>null),
      withTenant(session,client=>client.query('SELECT core.master_device_events(60) AS events')).then(result=>result.rows[0].events)
    ]);
    const peers=wireguardPeers(peerDump);
    const tunnels=operations.tunnels.map(({peerPublicKey,...tunnel})=>{
      const runtime=peerPublicKey?peers.get(peerPublicKey):null;
      return {...tunnel,connected:runtime?.connected??false,handshakeAgeSeconds:runtime?.handshakeAgeSeconds??null,lastHandshakeAt:runtime?.lastHandshakeAt??tunnel.lastRecordedHandshake,rxBytes:runtime?.rxBytes??null,txBytes:runtime?.txBytes??null,runtimeAvailable:peerDump!==null};
    });
    send(res,200,{sampledAt:new Date().toISOString(),platform,devices:operations.devices,tunnels,attention:operations.attention,servers:[nodeos,lprServerSnapshot(lprTelemetry)],logs:logs.slice(0,60),services:{api:'online',database:'online',wireguard:peerDump===null?'unknown':'online'},events:deviceEvents},correlationId);return;
  }
  if (key === "GET /v1/partner/health") {
    requireCapability(session, "overview.read");
    if (session.user.contextKind !== "partner") fail(403, "CONTEXT_DENIED", "Disponível apenas para parceiros.");
    const health = await withTenant(session, (client) => client.query("SELECT core.partner_health() AS health")).then((result) => result.rows[0].health);
    send(res, 200, { sampledAt: new Date().toISOString(), ...health }, correlationId);
    return;
  }
  if (key === "GET /v1/overview") {
    requireCapability(session, "overview.read");
    if (session.user.contextKind === 'partner') {
      const partnerResult = await withTenant(session, (client) => client.query("SELECT core.partner_overview() AS overview"));
      send(res, 200, partnerResult.rows[0].overview, correlationId);
      return;
    }
    const overviewSql = "SELECT (SELECT count(*)::int FROM ops.spaces WHERE tenant_id=$1 AND context_id=$2) AS spaces,(SELECT count(*)::int FROM ops.people WHERE tenant_id=$1 AND context_id=$2) AS people,(SELECT count(*)::int FROM ops.devices WHERE tenant_id=$1 AND context_id=$2) AS devices,(SELECT count(*)::int FROM ops.devices WHERE tenant_id=$1 AND context_id=$2 AND status='online') AS devices_online";
    const result = await withTenant(session, (client) => client.query(overviewSql, [session.tenantId, session.contextId]));
    send(res, 200, result.rows[0], correlationId);
    return;
  }
  if (url.pathname==="/v1/people/facial-devices" && await facialDevicesHandler(req,res,session,correlationId)) return;
  if (url.pathname.startsWith("/v1/people") && await personPasswordHandler(req,res,url,session,correlationId)) return;
  if (url.pathname.startsWith("/v1/people") && await personOpeningPermissionsHandler(req,res,url,session,correlationId)) return;
  if (url.pathname.startsWith("/v1/people") && await peopleHandler(req,res,url,session,correlationId)) return;
  if (key === "POST /v1/people/accounts") {
    fail(410,'USE_PORTAL_INVITATION','Cadastre a pessoa e gere seu convite de acesso ao portal.');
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
    const limitInput = url.searchParams.get("limit");
    if (limitInput !== null && !/^[1-9][0-9]{0,2}$/.test(limitInput)) fail(400, "VALIDATION_ERROR", "limite de auditoria inválido");
    const limit = Math.min(Number(limitInput || 50), 200);
    const action = url.searchParams.get("action");
    const resourceType = url.searchParams.get("resourceType");
    if (action !== null && !/^[a-z0-9._-]{1,120}$/i.test(action)) fail(400, "VALIDATION_ERROR", "ação de auditoria inválida");
    if (resourceType !== null && !/^[a-z0-9_-]{1,80}$/i.test(resourceType)) fail(400, "VALIDATION_ERROR", "recurso de auditoria inválido");
    const cursor = url.searchParams.get("cursor");
    let cursorAt = null;
    let cursorId = null;
    if (cursor !== null) {
      const separator = cursor.lastIndexOf("|");
      const value = separator > 0 ? cursor.slice(0, separator) : "";
      const identifier = separator > 0 ? cursor.slice(separator + 1) : "";
      const timestamp = new Date(value);
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || Number.isNaN(timestamp.valueOf()) || !/^\d{1,18}$/.test(identifier)) {
        fail(400, "VALIDATION_ERROR", "cursor de auditoria inválido");
      }
      cursorAt = timestamp.toISOString();
      cursorId = identifier;
    }
    const result = await withTenant(session, (client) => client.query(
      "SELECT a.id,a.action,a.resource_type,a.resource_id,a.correlation_id,a.metadata,a.created_at,a.user_id,u.name AS actor_name,u.email AS actor_email FROM core.audit_log a LEFT JOIN core.users u ON u.id=a.user_id WHERE a.tenant_id=$1 AND a.context_id=$2 AND ($3::text IS NULL OR a.action=$3) AND ($4::text IS NULL OR a.resource_type=$4) AND ($5::timestamptz IS NULL OR a.created_at<$5::timestamptz OR (a.created_at=$5::timestamptz AND a.id<$6::bigint)) ORDER BY a.created_at DESC,a.id DESC LIMIT $7",
      [session.tenantId, session.contextId, action, resourceType, cursorAt, cursorId, limit]
    ));
    const items = result.rows.map((row) => ({
      id: String(row.id), action: row.action, resourceType: row.resource_type, resourceId: row.resource_id,
      correlationId: row.correlation_id, metadata: row.metadata, createdAt: row.created_at,
      actor: row.user_id ? { id: row.user_id, name: row.actor_name, email: row.actor_email } : null,
    }));
    const tail = result.rows.at(-1);
    const nextCursor = result.rows.length === limit && tail ? `${new Date(tail.created_at).toISOString()}|${tail.id}` : null;
    send(res, 200, { items, nextCursor }, correlationId);
    return;
  }
  fail(404, "NOT_FOUND", "Rota não encontrada");
}

const cowork=coworkHandler({query,withTenant,readJson,send,fail,rateLimit,clientIp,requireCapability,enabledModules,audit});
const coworkBooking=coworkBookingHandler({query,withTenant,readJson,send,fail,rateLimit,clientIp,requireCapability,enabledModules,audit,sameOrigin});
const platformFinance=platformFinanceHandler({withTenant,readJson,send,fail,sameOrigin});
const financeWebhook=platformFinanceWebhook({query,readJson,send,fail});
// Disabled by default; do not enable until SQL grants, all writers, public
// invitation registration and recovery have been validated in isolation.
const communityEnabled=process.env.COMMUNITY_ENABLED==='1';
const communityAccess=communityEntitlements({withTenant,requireEnabledModules,requireCapability});
const partnerStructure=partnerStructureHandler({withTenant,readJson,send,fail,idempotent,sameOrigin});
const personActions=personActionsHandler({withTenant,readJson,send,fail,idempotent,sameOrigin,requireCapability,requireCommunityEntitlement:communityAccess.requireCommunityEntitlement});
const unitsOverview=communityOverviewHandler({withTenant,send,requireCapability});
const communityManager=communityManagerHandler({withTenant,readJson,send,fail,idempotent,randomUUID,audit,sameOrigin,requireCommunityEntitlement:communityAccess.requireCommunityEntitlement,deviceProfileById});
const communityPortal=communityPortalHandler({withTenant,readJson,send,fail,idempotent,randomUUID,audit,sameOrigin,requireResidentEntitlement:communityAccess.requireResidentEntitlement,residentFeatures:communityAccess.residentFeatures,inviteKey:process.env.COMMUNITY_INVITE_KEY,validateLocationRules,getLocationRules});
const handleCommonAreas=commonAreasHandler({withTenant,readJson,send,fail,audit,sameOrigin,requireCapability,randomUUID});
const handleDeliveries=deliveriesHandler({withTenant,readJson,send,fail,sameOrigin,requireCapability,enabledModules,audit,randomUUID});
const communityVisitPublic=communityVisitPublicHandler({query,withTenant,readJson,send,fail,sameOrigin,rateLimit,clientIp,randomUUID,requirePublicInviteEntitlement:communityAccess.requirePublicInviteEntitlement,auditPublicVisit:async(c,s,id,cid)=>c.query("INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata) VALUES($1,$2,NULL,'community.visit.registered','CommunityVisit',$3,$4,'{}'::jsonb)",[s.tenantId,s.contextId,id,cid])});
const portal=portalHandler({query,withTenant,readJson,send,fail,rateLimit,clientIp,token,tokenHash,hashPassword,verifyPassword,sameOrigin});
const flat={private:flatHandler({withTenant,send,fail,readJson,hashPassword,randomUUID,audit,idempotent,enabledModules})};
const flatNext=flatOperations({query,withTenant,readJson,send,fail,randomUUID,audit,enabledModules,token,tokenHash,hashPassword,verifyPassword,sameOrigin,rateLimit,clientIp});
const turn=nodevoiceTurn({keyId:process.env.NODEVOICE_TURN_KEY_ID,apiToken:process.env.NODEVOICE_TURN_API_TOKEN});
const voiceRouteStore=nodevoiceRouteStore({staticFile:process.env.NODEVOICE_ROUTES_FILE,managedFile:process.env.NODEVOICE_MANAGED_ROUTES_FILE||'/opt/noduos/shared/secrets/device-credentials/nodevoice-managed-routes.json'});
const voiceDeskFile=process.env.NODEVOICE_DESK_FILE||'/opt/noduos/shared/secrets/device-credentials/nodevoice-desk.json';
const voiceDeskStore=async()=>{
 try{
  const value=JSON.parse(await readFile(voiceDeskFile,'utf8'));
  if(!value||!safeUuid(value.tenantId)||!safeUuid(value.contextId)||!safeUuid(value.userId)||!/^nv-[a-z0-9-]{1,40}$/.test(value.endpoint||'')||typeof value.password!=='string'||value.password.length<24)return null;
  return value;
 }catch{return null;}
};
const modernDesks=deskStore('/opt/noduos/shared/secrets/device-credentials/nodevoice-desks.json');
const combinedDesks={
 list:async()=>{const legacy=await voiceDeskStore(),modern=await modernDesks.list();return legacy?[{...legacy,enabled:true},...modern]:modern},
 insert:async desk=>{const legacy=await voiceDeskStore();if(legacy&&legacy.tenantId===desk.tenantId&&legacy.contextId===desk.contextId&&legacy.userId===desk.userId)throw Error('DESK_CONFLICT');return modernDesks.insert(desk)}
};
const voiceRouting=nodevoiceRouting({withTenant,send,readJson,sameOrigin,turn,rateLimit,routeStore:voiceRouteStore,deskStore:()=>combinedDesks.list()});
const handleVoiceDesk=deskHandler({withTenant,readJson,sameOrigin,send,store:combinedDesks,hasModule:session=>withTenant(session,voipEnabled),requireCapability,audit});
const handleVoiceContingency=contingencyHandler({withTenant,readJson,sameOrigin,send,hasModule:session=>withTenant(session,voipEnabled),requireCapability,audit});
const handleVoip=voipHandler({withTenant,readJson,send,fail,idempotent,randomUUID,audit,sameOrigin,requireCapability,pilotRoutes:voiceRouting.managementRoutes,stageProvisioning:item=>voiceRouteStore.stage(item),removeProvisioning:id=>voiceRouteStore.remove(id)});
const internalDeskProvisioning=deskProvisioning({store:modernDesks,isEligible:async desk=>{
  if(!safeUuid(desk.approvedBy)||!safeUuid(desk.userId)||!safeUuid(desk.tenantId)||!safeUuid(desk.contextId))return false;
  try{return await withTenant({tenantId:desk.tenantId,contextId:desk.contextId,userId:desk.approvedBy},async c=>(await c.query('SELECT voip.desk_user_is_eligible($1) AS eligible',[desk.userId])).rows[0]?.eligible===true)}
  catch(error){if(error?.code==='42501')return false;throw error}
}});
const nodevoiceProvisioning={
  pendingDesks:()=>internalDeskProvisioning.pendingDesks(),
  verifyDesk:endpoint=>internalDeskProvisioning.verifyDesk(endpoint),
  authorizeDesk:(contextId,endpoint)=>internalDeskProvisioning.authorizeDesk(contextId,endpoint),
  nextForContext:async(contextId)=>{
    const item=(await query('SELECT voip.nodevoice_next_provisioning_for_context($1) AS item',[contextId])).rows[0]?.item;
    if(!item)return null;
    if(item.contextId!==contextId)throw Object.assign(Error('NodeVoice context mismatch'),{code:'NODEVOICE_SECRET_UNAVAILABLE'});
    const route=await voiceRouteStore.prepareProvisioning(item);
    return {...item,endpoint:route.endpoint,password:route.password};
  },
  next:async()=>{const item=(await query('SELECT voip.nodevoice_next_provisioning() AS item')).rows[0]?.item;if(!item)return null;const route=await voiceRouteStore.prepareProvisioning(item);return {...item,endpoint:route.endpoint,password:route.password};},
  desk:async()=>{const desk=await voiceDeskStore();return desk?{endpoint:desk.endpoint,password:desk.password,targets:deskTargets(desk,await voiceRouteStore.routes())}:null;},
  complete:async(requestId,success,detail)=>{if(success)await voiceRouteStore.activate(requestId);return (await query('SELECT voip.nodevoice_complete_provisioning($1,$2,$3) AS item',[requestId,success,detail])).rows[0]?.item;},
};
const handleNodevoice = nodevoiceBridge({resolveRoute:voiceRouting.resolveRoute,provisioning:nodevoiceProvisioning,send,enabled:process.env.NODEVOICE_BRIDGE_ENABLED==='1',secret:process.env.NODEVOICE_SHARED_SECRET||''});
const server = http.createServer(async (req, res) => {
  metrics.requests += 1;
  const began = Date.now();
  const supplied = req.headers["x-correlation-id"];
  const correlationId = safeUuid(supplied) ? supplied : randomUUID();
  let status = 500;
  let mediaRequest = false;
  try {
    const url = new URL(req.url || "/", "http://localhost");
    mediaRequest = req.method === "GET" && /^\/v1\/stream-preview\/[A-Za-z0-9_-]{40,}\//.test(url.pathname);
    rateLimit(`${mediaRequest ? "media" : "general"}:${clientIp(req)}`, mediaRequest ? 4000 : 180, 60 * 1000);
    if (!(await handleLocalCameraAgent(req,res,url,correlationId)) && !(await handleVideoAgent(req,res,url,correlationId)) && !(await handleNodevoice(req,res,url,correlationId)) && !(await handlePublic(req, res, url, correlationId))) await handlePrivate(req, res, url, correlationId);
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
    if(!mediaRequest || status >= 400)log({ level: "info", event: "request", method: req.method, path: (req.url || "/").split("?")[0], status, durationMs: Date.now() - began, correlationId });
  }
});

server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.keepAliveTimeout = 5000;
server.maxRequestsPerSocket = 500;

server.listen(config.port, config.host, () => { log({ level: "info", event: "started", host: config.host, port: config.port }); if(process.env.NODUOS_ANALYSIS_KEEPER!=='0')analysisKeeper.start(); });
let coworkWorkRunning=false;
const coworkWorkTimer=setInterval(async()=>{
  if(coworkWorkRunning)return;
  coworkWorkRunning=true;
  try{await coworkBooking.processPending();}catch(error){log({level:'error',event:'cowork_work_failed',code:error.code||'COWORK_WORK'});}finally{coworkWorkRunning=false;}
},10000);
coworkWorkTimer.unref();
// The scoped worker consults each active site's readers independently of the dashboard.
let intelbrasAccessWorkRunning=false;
const intelbrasAccessWorkTimer=setInterval(async()=>{
 if(intelbrasAccessWorkRunning||process.env.INTELBRAS_ACCESS_WORKER==='0')return;
 intelbrasAccessWorkRunning=true;
 try{
  const scopes=await query('SELECT tenant_id,context_id,user_id FROM core.intelbras_access_worker_scopes()');
  for(const item of scopes.rows){
   try{await refreshManagerFacials({tenantId:item.tenant_id,contextId:item.context_id,userId:item.user_id},{intelbrasOnly:true});}
   catch(error){log({level:'warn',event:'intelbras_access_worker_scope_failed',contextId:item.context_id,code:error.code||'WORKER_SCOPE_FAILED'});}
  }
 }catch(error){log({level:'error',event:'intelbras_access_worker_failed',code:error.code||'WORKER_FAILED'});}
 finally{intelbrasAccessWorkRunning=false;}
},60000);
intelbrasAccessWorkTimer.unref();
let retirementWorkRunning=false;
const retirementWorkTimer=setInterval(async()=>{
 if(retirementWorkRunning||process.env.CLIENT_RETIREMENT_WORKER==='0')return;
 retirementWorkRunning=true;
 try{await handleRetirement.processPending();}catch(error){log({level:'error',event:'retirement_work_pending',code:error.code||'RETIREMENT_WORK'});}finally{retirementWorkRunning=false;}
},5000);
retirementWorkTimer.unref();

async function shutdown(signal) {
  log({ level: "info", event: "shutdown", signal });
  videoStreams.close();
  analysisKeeper.stop();
  recorderSources.close();
  for(const previewId of streamPreviews.keys())stopStreamPreview(previewId);
  clearInterval(coworkWorkTimer);
  clearInterval(retirementWorkTimer);
  clearInterval(intelbrasAccessWorkTimer);
  server.close(async () => { await closePool().catch(() => undefined); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
