import type {CameraPreview} from './InlineCameraPreview.js';

export const LOCAL_CAMERA_BASE='http://127.0.0.1:17654';
export type LocalPreview=CameraPreview&{previewId:string;route:'local'};

async function localRequest<T>(path:string,token:string,init:RequestInit={},timeout=12000):Promise<T>{
 const headers=new Headers(init.headers);
 if(token)headers.set('authorization',`Bearer ${token}`);
 if(init.body)headers.set('content-type','application/json');
 const response=await fetch(LOCAL_CAMERA_BASE+path,{...init,headers,mode:'cors',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(timeout)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data?.error?.message||'Serviço local indisponível.');
 return data as T;
}
export async function checkLocalCameraService(){
 try{
  const result=await localRequest<{service:string;version:number}>('/v1/health','',{},3000);
  if(result.service!=='nodeos-local-camera'||result.version!==1)throw new Error('Serviço local incompatível.');
 }catch{throw new Error('Serviço local não encontrado. Instale o NodeOS Vídeo Local e permita o acesso à rede local no navegador.');}
}
export async function pairLocalCameraService(token:string,input:{agentId:string;secret:string;condominiumId:string;cameraId:string}){
 return localRequest<{paired:boolean;replacedAgentId:string|null}>('/v1/pair',token,{method:'POST',body:JSON.stringify(input)},15000);
}
export async function startLocalCamera(cameraId:string,grant:string,condominiumId:string,quality:'sd'|'hd'):Promise<LocalPreview>{
 const health=await localRequest<{qualityModes?:string[]}>('/v1/health','',{},3000);
 if(!health.qualityModes?.includes(quality))throw new Error('Atualize o NodeOS V�deo Local neste computador para escolher SD ou HD.');
 const result=await localRequest<LocalPreview>('/v1/streams',grant,{method:'POST',body:JSON.stringify({cameraId,condominiumId,quality})},15000);
 if(result.route!=='local'||!/^[A-Za-z0-9_-]{43}$/.test(result.previewId)||
    result.playlistUrl!==`${LOCAL_CAMERA_BASE}/v1/streams/${result.previewId}/index.m3u8`||
    result.statusUrl!==`${LOCAL_CAMERA_BASE}/v1/streams/${result.previewId}/status`||
    !Number.isFinite(result.expiresAt)||result.expiresAt<=Date.now()||result.expiresAt>Date.now()+360000)
  throw new Error('Resposta do serviço local inválida.');
 return result;
}
export async function stopLocalCamera(previewId:string){
 if(/^[A-Za-z0-9_-]{43}$/.test(previewId))await localRequest(`/v1/streams/${previewId}`,'',{method:'DELETE'},3000);
}
