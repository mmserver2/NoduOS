import {execFileSync} from 'node:child_process';
import {readFile,writeFile,rename,mkdir,chown,chmod} from 'node:fs/promises';
import net from 'node:net';
import {createHash} from 'node:crypto';
import {registeredCamera,inventory} from '../modules/condo-network/vision-registry.mjs';
import {decryptDeviceSecret} from '../apps/api/src/device-secrets.mjs';
import {deviceProfileById} from '../apps/api/src/device-profiles.mjs';

const directory='/var/lib/noduos-vision',configPath='/var/lib/noduos-media/go2rtc.yaml';
const dryRun=process.argv[2]==='--check';
if(process.argv.length>3||(process.argv[2]&&!dryRun))throw new Error('INVALID_MODE');
const mediaHost=process.env.NODUOS_VISION_MEDIA_HOST||'10.0.0.119';
if(!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(mediaHost))throw new Error('INVALID_MEDIA_HOST');
const mediaUsername=process.env.NODUOS_MEDIA_API_USERNAME||'';
const mediaPassword=process.env.NODUOS_MEDIA_API_PASSWORD||'';
if(!mediaUsername||!mediaPassword)throw new Error('MEDIA_API_AUTH_REQUIRED');
const mediaHeaders=()=>({authorization:`Basic ${Buffer.from(`${mediaUsername}:${mediaPassword}`).toString('base64')}`});
const sql=`BEGIN READ ONLY; SELECT coalesce(json_agg(s),'[]'::json) FROM (
 SELECT d.id,d.tenant_id,d.context_id,d.condominium_id,d.name,d.kind,
 host(d.ip_address) AS ip_address,d.api_scheme,d.api_port,d.profile_id,d.integration_state,
 (EXISTS(SELECT 1 FROM ops.video_lpr_selection s WHERE s.tenant_id=d.tenant_id AND s.context_id=d.context_id AND s.condominium_id=d.condominium_id AND s.device_id=d.id AND s.selected)
  OR EXISTS(SELECT 1 FROM ops.video_intelligence_rules r WHERE r.tenant_id=d.tenant_id AND r.context_id=d.context_id AND r.condominium_id=d.condominium_id AND r.device_id=d.id AND r.enabled)) AS lpr_needed,
 t.id AS tunnel_id,t.status AS tunnel_status,t.remote_subnet,t.virtual_subnet,t.routing_mode,t.client_tunnel_address
 FROM ops.devices d JOIN core.tenants tenant ON tenant.id=d.tenant_id AND tenant.status='active'
 JOIN core.contexts context ON context.id=d.context_id AND context.tenant_id=d.tenant_id AND context.status='active'
 JOIN ops.condominiums c ON c.id=d.condominium_id AND c.tenant_id=d.tenant_id AND c.context_id=d.context_id AND c.status='active'
 JOIN LATERAL (SELECT * FROM ops.network_tunnels WHERE tenant_id=d.tenant_id AND context_id=d.context_id AND condominium_id=d.condominium_id AND status IN ('active','connected') ORDER BY created_at DESC LIMIT 1) t ON true
 WHERE d.kind IN ('camera','nvr') AND d.ip_address IS NOT NULL
 AND EXISTS(SELECT 1 FROM core.module_entitlements e WHERE e.tenant_id=d.tenant_id AND e.context_id=d.context_id AND e.module_id='condo.devices' AND e.enabled)
 ORDER BY d.id) s; COMMIT;`;
const raw=execFileSync('/usr/sbin/runuser',['-u','postgres','--','/usr/bin/psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-d','noduos','-c',sql],{encoding:'utf8',timeout:10000,maxBuffer:2097152});
const rows=JSON.parse(raw.trim());
const tcp=(host,port)=>new Promise(resolve=>{const s=net.createConnection({host,port});let finished=false;const done=v=>{if(finished)return;finished=true;s.destroy();resolve(v);};s.setTimeout(1800);s.once('connect',()=>done(true));s.once('error',()=>done(false));s.once('timeout',()=>done(false));});
const desired=[],pending=[],lprDesired=[];
for(const row of rows){
 try{
  const item=registeredCamera(row,await decryptDeviceSecret(row.id),mediaHost);
  if(!item)continue;
  const route=JSON.parse(execFileSync('/usr/sbin/ip',['-j','route','get',item.address],{encoding:'utf8',timeout:3000}))[0];
  if(route?.dev!==(process.env.WIREGUARD_SERVER_INTERFACE_NAME||'wg0'))throw new Error('WRONG_TUNNEL_ROUTE');
  item.public.available=await tcp(item.address,item.port);
  desired.push(item);
  if(row.lpr_needed)lprDesired.push(item);
 }catch(error){pending.push({id:row.id,reason:['CREDENTIALS_REQUIRED','WRONG_TUNNEL_ROUTE'].includes(error.message)?error.message:'CAMERA_CONFIGURATION_PENDING'});}
}
if(dryRun){console.log(JSON.stringify({checkOnly:true,registered:rows.length,eligible:desired.length,reachable:desired.filter(x=>x.public.available).length,pending:pending.length}));process.exit(0);}
const previous=JSON.parse(await readFile(directory+'/state.json','utf8').catch(()=>'{"managed":[],"sources":{},"managedLpr":[]}'));
const yaml=JSON.parse(execFileSync('/usr/bin/python3',['-c','import yaml,json,sys; print(json.dumps(yaml.safe_load(open(sys.argv[1]))))',configPath],{encoding:'utf8',timeout:3000}));
yaml.streams||={};
const existingResponse=await fetch('http://127.0.0.1:1984/api/streams',{headers:mediaHeaders(),signal:AbortSignal.timeout(5000)});
if(!existingResponse.ok)throw new Error('MEDIA_UNAVAILABLE');
const existing=await existingResponse.json();
const nextSources={},owned=new Set(previous.managed||[]),nextManaged=[];
for(const item of desired.flatMap(camera=>camera.low?[camera,camera.low]:[camera])){
 const current=yaml.streams[item.alias];
 if(!owned.has(item.alias)&&current&&JSON.stringify(Array.isArray(current)?current:[current])!==JSON.stringify([item.source]))throw new Error('MEDIA_ALIAS_OWNERSHIP_CONFLICT');
 if(previous.sources?.[item.alias]!==createHash('sha256').update(item.source).digest('hex')||!existing[item.alias]){
  const url=new URL('http://127.0.0.1:1984/api/streams');url.searchParams.set('name',item.alias);url.searchParams.set('src',item.source);
  const response=await fetch(url,{method:'PUT',headers:mediaHeaders(),signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error('MEDIA_SOURCE_REJECTED');
 }
 nextSources[item.alias]=createHash('sha256').update(item.source).digest('hex');nextManaged.push(item.alias);
}
// A missing secret or temporary route failure is not a camera deletion. Keep
// those registrations and sources; only removal/disablement in canonical data
// removes the alias. Never touch NodeOS's existing cam_* sources.
const registeredIds=new Set(rows.filter(r=>r.integration_state?.vision?.enabled!==false&&deviceProfileById(r.profile_id)?.status==='ready'&&deviceProfileById(r.profile_id)?.features?.includes('live-stream')).map(r=>r.id.replaceAll('-','')));
for(const alias of owned){
 if(nextManaged.includes(alias))continue;
 if(registeredIds.has(alias.replace(/^vision_(?:cam|low)_/,''))){
  nextManaged.push(alias);nextSources[alias]=previous.sources[alias];
  continue;
 }
 const url=new URL('http://127.0.0.1:1984/api/streams');url.searchParams.set('src',alias);
 const response=await fetch(url,{method:'DELETE',headers:mediaHeaders(),signal:AbortSignal.timeout(5000)});
 if(!response.ok&&response.status!==404)throw new Error('MEDIA_REMOVAL_FAILED');
 delete yaml.streams[alias];
}
// Mirror cameras that video-intelligence/LPR rules actually use into the
// agent-facing go2rtc (separate instance from the Frigate-facing one above;
// no auth configured, local-only). A camera selected for video-intelligence
// never gets real frames without this — previously a manual, per-camera fix
// (see memory: nodeos-plataforma-automatizar). Only fills in cameras with NO
// registration at all: an existing entry may be hand-curated with failover
// sources go2rtc supports and this script's single-source view can't express,
// so it is never touched. Best-effort: a hiccup here must never fail the
// Frigate sync this script primarily exists for.
const lprBase='http://127.0.0.1:19841',lprManaged=new Set(previous.managedLpr||[]),nextManagedLpr=[];
try{
 const lprExistingResponse=await fetch(lprBase+'/api/streams',{signal:AbortSignal.timeout(5000)});
 if(lprExistingResponse.ok){
  const lprExisting=await lprExistingResponse.json();
  for(const item of lprDesired.flatMap(camera=>camera.low?[camera,camera.low]:[camera])){
   if(lprExisting[item.alias])continue;
   const url=new URL(lprBase+'/api/streams');url.searchParams.set('name',item.alias);url.searchParams.set('src',item.source);
   const response=await fetch(url,{method:'PUT',signal:AbortSignal.timeout(10000)}).catch(()=>null);
   if(response?.ok)nextManagedLpr.push(item.alias);
  }
  const lprNeededIds=new Set(lprDesired.map(camera=>camera.public.id.replaceAll('-','')));
  for(const alias of lprManaged){
   if(nextManagedLpr.includes(alias)||lprNeededIds.has(alias.replace(/^vision_(?:cam|low)_/,'')))continue;
   const url=new URL(lprBase+'/api/streams');url.searchParams.set('src',alias);
   await fetch(url,{method:'DELETE',signal:AbortSignal.timeout(5000)}).catch(()=>{});
  }
 }
}catch{/* LPR relay unavailable this cycle; retried automatically next run. */}
await mkdir(directory,{recursive:true,mode:0o750});
const atomic=async(path,data,mode=0o600)=>{await writeFile(path+'.next',data,{mode});await chmod(path+'.next',mode);await rename(path+'.next',path);};
// go2rtc persists its own PUT/DELETE updates. Do not rewrite a stale snapshot
// over streams that the existing NodeOS application may concurrently register.
const last=JSON.parse(await readFile(directory+'/inventory.json','utf8').catch(()=>'{"cameras":[]}'));
const cameras=desired.map(x=>x.public);
for(const camera of last.cameras||[])if(registeredIds.has(camera.id.replaceAll('-',''))&&!cameras.some(c=>c.id===camera.id))cameras.push({...camera,available:false});
const manifest=inventory(cameras);manifest.pending=pending;
manifest.generation=createHash('sha256').update(JSON.stringify(cameras.map(({available,...c})=>c))).digest('hex');
await atomic(directory+'/state.json',JSON.stringify({managed:nextManaged,sources:nextSources,managedLpr:nextManagedLpr}));
await atomic(directory+'/inventory.json',JSON.stringify(manifest)+'\n',0o640);
const gid=Number(execFileSync('getent',['group','nodeos-vision'],{encoding:'utf8'}).split(':')[2]);
await chown(directory+'/inventory.json',0,gid);
// Status-only summary (no camera names, IPs or RTSP sources) so noduos-api can show
// sync health in the UI without needing access to the sensitive vision inventory.
const statusSummary={registered:rows.length,published:cameras.length,reachable:cameras.filter(c=>c.available).length,pending:pending.length,generatedAt:new Date().toISOString()};
const statusDir='/var/lib/noduos-vision-status';
await mkdir(statusDir,{recursive:true,mode:0o755});
await chmod(statusDir,0o755);
await atomic(statusDir+'/status.json',JSON.stringify(statusSummary)+'\n',0o644);
console.log(JSON.stringify(statusSummary));
