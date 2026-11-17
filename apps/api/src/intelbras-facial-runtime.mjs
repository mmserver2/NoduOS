import {createHash} from 'node:crypto';
import {findIntelbrasUser,findIntelbrasFace,putIntelbrasUser,putIntelbrasFace,verifyIntelbrasUser,removeIntelbrasUser} from './intelbras-access.mjs';

export function intelbrasPersonId(reference){
 if(typeof reference!=='string'||!reference)throw new Error('Identificador facial ausente.');
 return BigInt('0x'+createHash('sha256').update(reference).digest('hex').slice(0,24)).toString();
}
// Do not replace an existing device user unless NodeOS has recorded ownership.
export async function syncIntelbrasPerson({target,row,image,markOwned}){
 const id=intelbrasPersonId(row.external_person_id),exists=await findIntelbrasUser(target,id);
 if(exists&&!row.intelbras_owner_verified)throw new Error('ID ja utilizado no equipamento; revise o cadastro antes de sincronizar.');
 if(!row.desired_enabled){
  if(exists)await removeIntelbrasUser(target,id);
  if(await findIntelbrasUser(target,id))throw new Error('Remocao ainda nao confirmada no facial.');
  return 'removed';
 }
 if(row.valid_until)throw new Error('Validade temporaria ainda nao disponivel neste perfil.');
 if(!row.photo_ref)throw new Error('Adicione uma foto antes de liberar o facial.');
 if(!Buffer.isBuffer(image)||image.length<1||image.length>102400)throw new Error('Foto facial invalida.');
 await putIntelbrasUser(target,{id,name:row.name,existing:exists});
 if(!row.intelbras_owner_verified)await markOwned();
 const faceExists=exists?await findIntelbrasFace(target,id):false;
 await putIntelbrasFace(target,{id,image,existing:faceExists});
 if(!await verifyIntelbrasUser(target,id)||!await findIntelbrasFace(target,id))throw new Error('Cadastro facial ainda nao confirmado no equipamento.');
 return 'synced';
}
