import { isIP } from 'node:net';
import { digestAuthorization } from './intelbras-http.mjs';

const fail = code => { throw Object.assign(new Error(code), {code}); };

// The target must already have been resolved and authorized in the tenant's VPN.
// A redirect is never followed: credentials must not leave the selected device.
export async function intelbrasAccessRequest({address, port=80, scheme='http', username, password, path, method='GET', body, request=fetch}) {
 if (isIP(address)!==4 || !Number.isInteger(port) || port<1 || port>65535 || !['http','https'].includes(scheme)) fail('INVALID_DEVICE_TARGET');
 if (!username || !password) fail('CREDENTIALS_REQUIRED');
 if (typeof path!=='string' || !path.startsWith('/cgi-bin/') || /[\r\n\0#]/.test(path) || !['GET','POST'].includes(method)) fail('INVALID_DEVICE_REQUEST');
 const url=`${scheme}://${address}:${port}${path}`;
 const payload=body===undefined?undefined:JSON.stringify(body);
 const perform=authorization=>request(url,{method,redirect:'error',signal:AbortSignal.timeout(6000),headers:{accept:'text/plain, application/json',...(payload?{'content-type':'application/json'}:{}),...(authorization?{authorization}:{})},body:payload});
 let response=await perform();
 if(response.status===401){
  const challenge=response.headers.get('www-authenticate');
  await response.body?.cancel();
  response=await perform(digestAuthorization(challenge,{username,password,method,uri:path}));
 }
 const reader=response.body?.getReader(); let bytes=0; const chunks=[];
 try { if(reader) while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>262144)fail('DEVICE_RESPONSE_TOO_LARGE');chunks.push(Buffer.from(value));} }
 finally { await reader?.cancel().catch(()=>{}); }
 const text=Buffer.concat(chunks).toString('utf8').trim();
 if(response.status===401 || response.status===403)fail('DEVICE_AUTHENTICATION_FAILED');
 if(!response.ok)fail('DEVICE_REQUEST_FAILED');
 return text;
}

// “OK” confirms receipt of the command, not that a physical door opened.
export async function openIntelbrasDoor(target, channel=1) {
 if (!Number.isInteger(channel) || channel<1 || channel>255) fail('INVALID_DOOR_CHANNEL');
 const text=await intelbrasAccessRequest({...target,path:`/cgi-bin/accessControl.cgi?action=openDoor&channel=${channel}`,method:'GET'});
 return text==='OK' ? 'accepted' : 'unknown';
}

function userId(id){ if(typeof id!=='string'||!/^[A-Za-z0-9]{1,30}$/.test(id))fail('INVALID_USER_ID');return encodeURIComponent(id); }
function userPath(resource,action,id){return `/cgi-bin/${resource}.cgi?action=${action}&UserIDList[0]=${userId(id)}`;}
function hasField(text,key,value){return text.split(/\r?\n/).some(line=>line===`${key}=${value}`);}

export async function findIntelbrasUser(target,id){
 const text=await intelbrasAccessRequest({...target,path:userPath('AccessUser','list',id)});
 if(/^(error|fail|invalid)/i.test(text))fail('DEVICE_OPERATION_NOT_CONFIRMED');
 return hasField(text,'Users[0].UserID',id);
}
export async function verifyIntelbrasUser(target,id){
 const text=await intelbrasAccessRequest({...target,path:userPath('AccessUser','list',id)});
 if(/^(error|fail|invalid)/i.test(text))fail('DEVICE_OPERATION_NOT_CONFIRMED');
 return hasField(text,'Users[0].UserID',id) && hasField(text,'Users[0].Doors[0]','0') && hasField(text,'Users[0].Authority','2') && hasField(text,'Users[0].ValidFrom','2020-01-01 00:00:00') && hasField(text,'Users[0].ValidTo','2037-12-31 23:59:59');
}
export async function findIntelbrasFace(target,id){
 const text=await intelbrasAccessRequest({...target,path:userPath('AccessFace','list',id)});
 if(/^(error|fail|invalid)/i.test(text))fail('DEVICE_OPERATION_NOT_CONFIRMED');
 return hasField(text,'FaceDataList[0].UserID',id) && /^FaceDataList\[0\]\.PhotoData\[0\]=\S+/m.test(text);
}
async function requireOk(target,path,body){const text=await intelbrasAccessRequest({...target,path,method:'POST',body});if(text!=='OK')fail('DEVICE_OPERATION_NOT_CONFIRMED');}
export async function putIntelbrasUser(target,{id,name,existing=false}){
 userId(id);if(typeof name!=='string'||!name.trim()||name.length>64)fail('INVALID_USER_NAME');
 const user={UserID:id,UserName:name,UserType:0,Authority:2,Doors:[0],TimeSections:[255],ValidFrom:'2020-01-01 00:00:00',ValidTo:'2037-12-31 23:59:59'};
 await requireOk(target,`/cgi-bin/AccessUser.cgi?action=${existing?'updateMulti':'insertMulti'}`,{UserList:[user]});
}
export async function putIntelbrasFace(target,{id,image,existing=false}){
 userId(id);if(!Buffer.isBuffer(image)||image.length<1||image.length>102400)fail('INVALID_FACE_IMAGE');
 await requireOk(target,`/cgi-bin/AccessFace.cgi?action=${existing?'updateMulti':'insertMulti'}`,{FaceList:[{UserID:id,PhotoData:[image.toString('base64')]}]});
}
export async function removeIntelbrasUser(target,id){
 const text=await intelbrasAccessRequest({...target,path:userPath('AccessUser','removeMulti',id)});
 if(text!=='OK')fail('DEVICE_OPERATION_NOT_CONFIRMED');
}
export async function syncIntelbrasFace(target,{id,name,image,enabled=true}){
 const exists=await findIntelbrasUser(target,id);
 if(!enabled){
  if(exists)await removeIntelbrasUser(target,id);
  if(await findIntelbrasUser(target,id))fail('DEVICE_REMOVAL_NOT_CONFIRMED');
  return 'removed';
 }
 if(!Buffer.isBuffer(image)||image.length<1||image.length>102400)fail('INVALID_FACE_IMAGE');
 await putIntelbrasUser(target,{id,name,existing:exists});
 const faceExists=exists?await findIntelbrasFace(target,id):false;
 await putIntelbrasFace(target,{id,image,existing:faceExists});
 if(!await verifyIntelbrasUser(target,id)||!await findIntelbrasFace(target,id))fail('DEVICE_ENROLLMENT_NOT_CONFIRMED');
 return 'synced';
}
