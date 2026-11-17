import {transportAddress} from './transport.mjs';
import {deviceProfileById} from '../../apps/api/src/device-profiles.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const visionAlias=id=>{if(!uuid.test(id))throw new Error('INVALID_DEVICE_ID');return `vision_cam_${id.replaceAll('-','')}`;};
export function registeredCamera(row,credentials,mediaHost){
 for(const field of ['id','tenant_id','context_id','condominium_id','tunnel_id'])if(!uuid.test(row[field]||''))throw new Error('INVALID_CAMERA_SCOPE');
 if(!['camera','nvr'].includes(row.kind)||!['active','connected'].includes(row.tunnel_status)||row.integration_state?.vision?.enabled===false)return null;
 const profile=deviceProfileById(row.profile_id);
 if(profile?.status!=='ready'||!profile.features?.includes('live-stream'))return null;
 if(!credentials?.username||!credentials?.password)throw new Error('CREDENTIALS_REQUIRED');
 const address=transportAddress(row,row.ip_address);
 const port=profile.rtspPort||(row.api_scheme==='rtsp'?Number(row.api_port):554);
 if(!Number.isInteger(port)||port<1||port>65535)throw new Error('INVALID_RTSP_PORT');
 const url=new URL(`rtsp://${address}:${port}/${profile.streamPath||'cam/realmonitor?channel=1&subtype=0'}`);
 url.username=credentials.username;url.password=credentials.password;
 const alias=visionAlias(row.id);
 // Only create a low-bandwidth alias when a profile explicitly describes it or
 // the main stream exposes the standard Intelbras subtype parameter.
 const lowPath=row.kind === 'nvr' ? null : profile.substreamPath || ((profile.streamPath||'cam/realmonitor?channel=1&subtype=0').includes('subtype=0') ? (profile.streamPath||'cam/realmonitor?channel=1&subtype=0').replace(/([?&]subtype=)0(?=&|$)/,'$11') : null);
 const lowUrl=lowPath?new URL(`rtsp://${address}:${port}/${lowPath}`):null;
 if(lowUrl){lowUrl.username=credentials.username;lowUrl.password=credentials.password;}
 return {source:url.href,address,port,alias,low:lowUrl?{alias:`vision_low_${row.id.replaceAll('-','')}`,source:lowUrl.href}:null,public:{
  id:row.id,tenantId:row.tenant_id,contextId:row.context_id,condominiumId:row.condominium_id,tunnelId:row.tunnel_id,
  name:row.name||row.id,profileId:row.profile_id,key:`nd_${row.id.replaceAll('-','')}`,
  rtsp:`rtsp://${mediaHost}:8554/${alias}`,
 }};
}

export function inventory(cameras){
 const ids=new Set(),keys=new Set();
 for(const camera of cameras){if(ids.has(camera.id)||keys.has(camera.key))throw new Error('DUPLICATE_CAMERA');ids.add(camera.id);keys.add(camera.key);}
 return {version:1,generatedAt:new Date().toISOString(),cameras};
}
