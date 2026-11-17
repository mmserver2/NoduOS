import {createCipheriv,createDecipheriv,createHmac,randomBytes} from 'node:crypto';
import {communityInstant} from '../../../modules/condo-management/community-policy.mjs';

const reject=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function personProfileInput(value){
 if(value===undefined)return null; // Old API clients keep existing permissions.
 if(!value||!['resident','visitor','provider'].includes(value.kind))reject(400,'PERSON_KIND_REQUIRED','Escolha morador, visitante ou prestador.');
 if(!Array.isArray(value.spaceIds)||!value.spaceIds.length||value.spaceIds.length>100||value.spaceIds.some(id=>typeof id!=='string'||!uuid.test(id))||new Set(value.spaceIds).size!==value.spaceIds.length)reject(400,'PERSON_SPACES_REQUIRED','Selecione os espaços de acesso desta pessoa.');
 const unitId=value.unitId||null;
 if(unitId!==null&&!uuid.test(unitId))reject(400,'PERSON_UNIT_INVALID','Unidade inválida.');
 if(value.kind==='resident'&&(!unitId||value.validity!=='permanent'))reject(400,'PERSON_RESIDENT_UNIT_REQUIRED','O morador deve ter uma unidade e vínculo definitivo.');
 let validFrom=null,validUntil=null;
 if(value.kind!=='resident'){
  const start=communityInstant(value.validFrom),end=communityInstant(value.validUntil);
  if(value.validity!=='period'||start===null||end===null||end<=start)reject(400,'PERSON_PERIOD_REQUIRED','Visitantes e prestadores precisam de início e fim válidos.');
  validFrom=new Date(start).toISOString();validUntil=new Date(end).toISOString();
 }
 return {kind:value.kind,unitId,validFrom,validUntil,spaceIds:[...value.spaceIds].sort()};
}
export async function savePersonProfile(client,session,personId,profile){
 if(!profile)return;
 if(!['owner','admin'].includes(session.role)||session.user?.contextKind!=='organization')reject(403,'PERSON_PROFILE_DENIED','Somente o gestor pode conceder vínculos e espaços.');
 try{await client.query('SELECT core.save_person_profile($1,$2::jsonb)',[personId,JSON.stringify(profile)]);}catch(error){
  if(['22023','23503','23514'].includes(error.code))reject(400,'PERSON_PROFILE_INVALID','Confira a unidade, os espaços ativos e o período desta pessoa.');
  throw error;
 }
}
function receiptKey(){
 const key=Buffer.from(process.env.DEVICE_SECRET_KEY||'','base64');
 if(key.length!==32)reject(503,'PERSON_CREDENTIAL_STORE_UNAVAILABLE','O cofre de credenciais está indisponível.');
 return createHmac('sha256',key).update('nodeos/person-account-receipt/v1').digest();
}
const aad=(session,id)=>Buffer.from(JSON.stringify([session.tenantId,session.contextId,session.userId,id]));
export function sealPersonPassword(session,id,password,now=Date.now()){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',receiptKey(),iv);cipher.setAAD(aad(session,id));
 const data=Buffer.concat([cipher.update(JSON.stringify({password,expiresAt:now+15*60*1000}),'utf8'),cipher.final()]);
 return {iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')};
}
export function openPersonPassword(session,id,sealed,now=Date.now()){
 if(!sealed)return null;
 const decipher=createDecipheriv('aes-256-gcm',receiptKey(),Buffer.from(sealed.iv,'base64'));decipher.setAAD(aad(session,id));decipher.setAuthTag(Buffer.from(sealed.tag,'base64'));
 const result=JSON.parse(Buffer.concat([decipher.update(Buffer.from(sealed.data,'base64')),decipher.final()]).toString('utf8'));
 return result.expiresAt>now?result.password:null;
}
export async function provisionPersonPortal(client,session,id,hashPassword,correlationId){
 if(!['owner','admin'].includes(session.role)||session.user?.contextKind!=='organization')return null;
 const password='N!'+randomBytes(18).toString('base64url')+'9a',credential=await hashPassword(password);
 let account;
 try{account=(await client.query('SELECT core.ensure_person_portal($1,$2,$3,$4::jsonb,$5) AS account',[id,credential.salt,credential.hash,JSON.stringify(credential.params),correlationId])).rows[0].account;}catch(error){
  if(error.code==='23505')reject(409,'PERSON_ACCOUNT_CONFLICT','Este e-mail já está vinculado a outra pessoa ou perfil neste ambiente.');
  if(error.code==='22023')reject(400,'PERSON_ACCOUNT_INVALID','Confira o e-mail e a situação da conta desta pessoa.');throw error;
 }
 return {...account,...(account.created?{sealedPassword:sealPersonPassword(session,id,password)}:{})};
}
