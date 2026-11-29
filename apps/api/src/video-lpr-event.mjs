import {safeUuid} from './security.mjs';

export function validateLprEvent(body,now=Date.now()) {
 if (!body || !safeUuid(body.id) || !safeUuid(body.deviceId)) throw new Error('INVALID_ID');
 const plate=String(body.plate||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 if(!/^[A-Z]{3}[0-9]{4}$/.test(plate)&&!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(plate)) throw new Error('INVALID_PLATE');
 if (typeof body.confidence !== 'number' || !Number.isFinite(body.confidence) || body.confidence < 0 || body.confidence > 1) throw new Error('INVALID_CONFIDENCE');
 if (typeof body.observedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(body.observedAt)) throw new Error('INVALID_TIME');
 const time=Date.parse(body.observedAt);
 if (!Number.isFinite(time) || time > now + 300000 || time < now - 7*86400000) throw new Error('INVALID_TIME');
 return {id:body.id,deviceId:body.deviceId,plate,confidence:body.confidence,observedAt:new Date(time).toISOString()};
}
