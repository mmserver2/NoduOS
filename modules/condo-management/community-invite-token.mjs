import {createHash,createHmac} from 'node:crypto';

// The key must be independently provisioned in protected server settings.
// Derivation lets an idempotent retry reproduce a link without storing the
// bearer secret in the idempotency response or database. Never log its output.
export function deriveVisitToken(keyHex,session,idempotencyKey){
 if(typeof keyHex!=='string'||!/^[a-f0-9]{64}$/i.test(keyHex))throw new Error('Visit invitation key unavailable');
 if(!session||![session.tenantId,session.contextId,session.userId].every(value=>typeof value==='string'&&value.length>0)||typeof idempotencyKey!=='string'||!/^[A-Za-z0-9._:-]{12,128}$/.test(idempotencyKey))throw Object.assign(new Error('Comando de convite inválido.'),{code:'VALIDATION_ERROR',status:400});
 const message=JSON.stringify(['community.visit.invitation.v1',session.tenantId,session.contextId,session.userId,idempotencyKey]);
 return createHmac('sha256',Buffer.from(keyHex,'hex')).update(message,'utf8').digest('base64url');
}
export function visitTokenHash(token){
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw Object.assign(new Error('Convite inválido.'),{code:'INVITATION_INVALID',status:400});
 return createHash('sha256').update(token,'utf8').digest('hex');
}
