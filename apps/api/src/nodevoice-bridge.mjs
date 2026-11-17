import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const HEALTH_PATH = '/v1/internal/nodevoice/health';
const EMPTY_HASH = createHash('sha256').update('').digest('hex');
export function signProbe(secret, timestamp, nonce) {
  return signRequest(secret,HEALTH_PATH,timestamp,nonce);
}
export function signRequest(secret,path,timestamp,nonce,method='GET') {
  return createHmac('sha256', secret).update(['v1',method,path,timestamp,nonce,EMPTY_HASH].join('\n')).digest('hex');
}

// All mutation endpoints intentionally have an empty body. Configuration and
// credentials are never placed in an URL or a request log; the NodeVoice
// agent obtains them from the protected route store in a later provisioning
// phase. This first bridge owns queue leasing and lifecycle confirmation.
export function nodevoiceBridge({ send, enabled = false, secret = '', now = Date.now, maximumNonces = 4096, resolveRoute, provisioning }) {
  const nonces = new Map();
  return async function handleNodevoice(req, res, url, correlationId) {
    if (!url.pathname.startsWith('/v1/internal/nodevoice/')) return false;
    const reply = (status, body) => { send(res,status,body,correlationId); return true; };
    if (!enabled) return reply(404,{code:'NOT_FOUND'});
    if (!/^[a-f0-9]{64}$/i.test(secret)) return reply(503,{code:'NODEVOICE_NOT_CONFIGURED'});
    const route=/^\/v1\/internal\/nodevoice\/routes\/([0-9]{1,6})\/([0-9a-f-]{36})$/.exec(url.pathname);
    const scopedRoute=/^\/v1\/internal\/nodevoice\/contexts\/([0-9a-f-]{36})\/routes\/([0-9]{1,6})\/([0-9a-f-]{36})$/i.exec(url.pathname);
    const scopedNext=/^\/v1\/internal\/nodevoice\/contexts\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/provisioning\/next$/i.exec(url.pathname);
    const next=url.pathname==='/v1/internal/nodevoice/provisioning/next';
    const desk=url.pathname==='/v1/internal/nodevoice/desk';
    const pendingDesks=url.pathname==='/v1/internal/nodevoice/desks/pending';
    const verifiedDesk=/^\/v1\/internal\/nodevoice\/desks\/(nv-d-[0-9a-f]{32})\/verified$/.exec(url.pathname);
    const authorizedDesk=/^\/v1\/internal\/nodevoice\/contexts\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/desks\/(nv-d-[0-9a-f]{32})\/authorized$/i.exec(url.pathname);
    const result=/^\/v1\/internal\/nodevoice\/provisioning\/([0-9a-f-]{36})\/(success|failed)\/([a-z0-9_-]{1,48})$/i.exec(url.pathname);
    if (url.pathname !== HEALTH_PATH && !route && !scopedRoute && !scopedNext && !next && !desk && !pendingDesks && !verifiedDesk && !authorizedDesk && !result) return reply(404,{code:'NOT_FOUND'});
    if (!((req.method==='GET'&&(route||scopedRoute||scopedNext||next||desk||pendingDesks||authorizedDesk||url.pathname===HEALTH_PATH)) || (req.method==='POST'&&(result||verifiedDesk)))) return reply(405,{code:'METHOD_NOT_ALLOWED'});
    if (req.headers['transfer-encoding'] || (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0')) {
      return reply(400,{code:'BODY_NOT_ALLOWED'});
    }
    const timestamp=req.headers['x-nodevoice-timestamp'];
    const nonce=req.headers['x-nodevoice-nonce'];
    const signature=req.headers['x-nodevoice-signature'];
    const current=now();
    if (typeof timestamp!=='string' || !/^\d{10}$/.test(timestamp) ||
        Math.abs(current-Number(timestamp)*1000)>30000 ||
        typeof nonce!=='string' || !/^[a-f0-9]{32}$/.test(nonce) ||
        typeof signature!=='string' || !/^[a-f0-9]{64}$/.test(signature)) {
      return reply(401,{code:'NODEVOICE_AUTH_FAILED'});
    }
    const expected=signRequest(secret,url.pathname,timestamp,nonce,req.method);
    if (!timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(expected,'hex'))) return reply(401,{code:'NODEVOICE_AUTH_FAILED'});
    for (const [key,expiry] of nonces) if (expiry<current) nonces.delete(key);
    if (nonces.has(nonce)) return reply(409,{code:'NODEVOICE_REPLAY'});
    // Retain even future-dated signatures until their full acceptance window ends.
    if (nonces.size>=maximumNonces) return reply(429,{code:'NODEVOICE_RATE_LIMITED'});
    nonces.set(nonce,Number(timestamp)*1000+30000);
    if(route||scopedRoute) {
      if(!resolveRoute)return reply(503,{code:'NODEVOICE_ROUTES_UNAVAILABLE'});
      const resolved=scopedRoute?await resolveRoute(scopedRoute[2],scopedRoute[3],correlationId,scopedRoute[1]):await resolveRoute(route[1],route[2],correlationId);
      return resolved?reply(200,resolved):reply(404,{code:'NODEVOICE_ROUTE_UNAVAILABLE'});
    }
    if(scopedNext) {
      if(!provisioning?.nextForContext)return reply(503,{code:'NODEVOICE_PROVISIONING_UNAVAILABLE'});
      const item=await provisioning.nextForContext(scopedNext[1],correlationId);
      return item?reply(200,item):reply(204,{});
    }
    if(pendingDesks) {
      if(!provisioning?.pendingDesks)return reply(503,{code:'NODEVOICE_PROVISIONING_UNAVAILABLE'});
      return reply(200,await provisioning.pendingDesks(correlationId));
    }
    if(verifiedDesk) {
      if(!provisioning?.verifyDesk)return reply(503,{code:'NODEVOICE_PROVISIONING_UNAVAILABLE'});
      return reply(200,await provisioning.verifyDesk(verifiedDesk[1],correlationId));
    }
    if(authorizedDesk) {
      if(!provisioning?.authorizeDesk)return reply(503,{code:'NODEVOICE_PROVISIONING_UNAVAILABLE'});
      const allowed=await provisioning.authorizeDesk(authorizedDesk[1],authorizedDesk[2]);
      return reply(200,{authorized:allowed===true});
    }
    if(next) {
      if(!provisioning?.next)return reply(503,{code:'NODEVOICE_PROVISIONING_UNAVAILABLE'});
      const item=await provisioning.next(correlationId);
      return item?reply(200,item):reply(204,{});
    }
    if(desk) {
      if(!provisioning?.desk)return reply(204,{});
      const item=await provisioning.desk(correlationId);
      return item?reply(200,item):reply(204,{});
    }
    if(result) {
      if(!provisioning?.complete)return reply(503,{code:'NODEVOICE_PROVISIONING_UNAVAILABLE'});
      const item=await provisioning.complete(result[1],result[2]==='success',result[3],correlationId);
      return reply(200,item);
    }
    return reply(200,{
      service:'nodeos',
      integration:'nodevoice',
      protocolVersion:1,
      mode:resolveRoute?'pilot':'simulation',
      physicalCommandsEnabled:false,
      checkedAt:new Date(current).toISOString(),
    });
  };
}
