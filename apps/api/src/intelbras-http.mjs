import {createHash,randomBytes} from 'node:crypto';
import {isIP} from 'node:net';
const reject=code=>{throw Object.assign(new Error(code),{code});};
const quote=value=>'"'+String(value).replaceAll('\\','\\\\').replaceAll('"','\\"')+'"';
export function digestAuthorization(challenge,{username,password,method='GET',uri,cnonce=randomBytes(16).toString('hex'),nc='00000001'}){
 if(!/^Digest\s/i.test(challenge||''))reject('DIGEST_REQUIRED');
 const fields=Object.create(null);
 for(const m of challenge.slice(7).matchAll(/(\w+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^,\s]+))/g))fields[m[1].toLowerCase()]=(m[2]??m[3]).replace(/\\(.)/g,'$1');
 const {realm,nonce,opaque}=fields,algorithm=(fields.algorithm||'MD5').toUpperCase();
 if(!realm||!nonce||[username,password,realm,nonce,uri,cnonce,opaque||''].some(v=>typeof v!=='string'||/[\r\n\0]/.test(v)))reject('DIGEST_INVALID');
 const base=algorithm.replace(/-SESS$/,''),alg=base==='MD5'?'md5':base==='SHA-256'?'sha256':null;
 if(!alg)reject('DIGEST_ALGORITHM_UNSUPPORTED');
 const hash=v=>createHash(alg).update(v).digest('hex');
 const qops=(fields.qop||'').split(',').map(v=>v.trim());
 if(fields.qop&&!qops.includes('auth'))reject('DIGEST_QOP_UNSUPPORTED');
 let ha1=hash(username+':'+realm+':'+password);
 if(algorithm.endsWith('-SESS'))ha1=hash(ha1+':'+nonce+':'+cnonce);
 const ha2=hash(method+':'+uri),qop=fields.qop?'auth':null;
 const response=hash(ha1+':'+nonce+':'+(qop?nc+':'+cnonce+':'+qop+':':'')+ha2);
 return 'Digest '+[`username=${quote(username)}`,`realm=${quote(realm)}`,`nonce=${quote(nonce)}`,`uri=${quote(uri)}`,`response=${quote(response)}`,`algorithm=${algorithm}`,...(opaque?[`opaque=${quote(opaque)}`]:[]),...(qop?[`qop=auth`,`nc=${nc}`,`cnonce=${quote(cnonce)}`]:algorithm.endsWith('-SESS')?[`cnonce=${quote(cnonce)}`]:[])].join(', ');
}
export const inspectionRequests=Object.freeze([
 {id:'model',path:'/cgi-bin/magicBox.cgi?action=getDeviceType',key:'type'},
 {id:'firmware',path:'/cgi-bin/magicBox.cgi?action=getSoftwareVersion',key:'version'},
 {id:'apiVersion',path:'/cgi-bin/IntervideoManager.cgi?action=getVersion&Name=CGI',key:'version'},
 {id:'deviceClass',path:'/cgi-bin/magicBox.cgi?action=getDeviceClass',key:'class'},
 {id:'onvifVersion',path:'/cgi-bin/IntervideoManager.cgi?action=getVersion&Name=Onvif',key:'version'},
 {id:'extraStreams',path:'/cgi-bin/magicBox.cgi?action=getProductDefinition&name=MaxExtraStream',key:'table.MaxExtraStream'},
]);
export function parseCgiValues(text){
 const values=Object.create(null);
 for(const line of text.split(/\r?\n/)){const m=line.match(/^([a-zA-Z][\w.[\]-]{0,120})=(.{1,512})$/);if(m&&!['__proto__','constructor','prototype'].includes(m[1]))values[m[1]]=m[2].trim();}
 return values;
}
async function boundedBody(response){
 if(!response.body)return '';
 const reader=response.body.getReader();let length=0;const chunks=[];
 try{while(true){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>65536)reject('DEVICE_RESPONSE_TOO_LARGE');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 return Buffer.concat(chunks).toString('utf8');
}
export async function inspectIntelbrasCamera({address,scheme='http',port=80,username,password,request=fetch}){
 if(isIP(address)!==4||!['http','https'].includes(scheme)||!Number.isInteger(port)||port<1||port>65535)reject('INVALID_DEVICE_TARGET');
 if(!username||!password)reject('CREDENTIALS_REQUIRED');
 const items=[];
 for(const spec of inspectionRequests){
  const url=scheme+'://'+address+':'+port+spec.path;
  const get=headers=>request(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(3500),headers:{accept:'text/plain',...headers}});
  let response;
  try{
   response=await get({});
   if(response.status===401){const challenge=response.headers.get('www-authenticate');await response.body?.cancel();const authorization=digestAuthorization(challenge,{username,password,uri:spec.path});response=await get({authorization});}
   if([401,403].includes(response.status)){await response.body?.cancel();reject('DEVICE_AUTHENTICATION_FAILED');}
   if(!response.ok){await response.body?.cancel();items.push({id:spec.id,state:response.status===404||response.status===501?'unsupported':'unavailable',httpStatus:response.status});continue;}
   const values=parseCgiValues(await boundedBody(response));
   // CGI unsupported replies and HTML login pages must never count as capabilities.
   const value=values[spec.key]??(spec.id==='extraStreams'?values.MaxExtraStream:undefined);
   items.push(value?{id:spec.id,state:'available',value}:{id:spec.id,state:'unsupported'});
  }catch(error){
   if(['DEVICE_AUTHENTICATION_FAILED','DIGEST_REQUIRED','DIGEST_INVALID','DIGEST_ALGORITHM_UNSUPPORTED','DIGEST_QOP_UNSUPPORTED'].includes(error.code))throw error;
   items.push({id:spec.id,state:'unavailable'});
  }
 }
 return {items,apiVersion:items.find(i=>i.id==='apiVersion'&&i.state==='available')?.value||null,model:items.find(i=>i.id==='model'&&i.state==='available')?.value||null,configurationChanged:false};
}
