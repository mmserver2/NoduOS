import {randomBytes,createHash} from 'node:crypto';
import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';

const endpoint=value=>/^nv-[a-z0-9-]{1,40}$/.test(value);
const uuid=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
function normalize(route,{managed=false}={}){
 if(!route||typeof route!=='object'||!uuid(route.tenantId)||!uuid(route.contextId)||!uuid(route.unitId)||!uuid(route.personId)||!endpoint(route.endpoint)||!/^[0-9]{1,6}$/.test(route.extension)||!/^[0-9]{8,15}$/.test(route.mobile)||typeof route.password!=='string'||route.password.length<24)return null;
 if(managed&&(!uuid(route.requestId)||typeof route.enabled!=='boolean'))return null;
 return {requestId:route.requestId||null,tenantId:route.tenantId,contextId:route.contextId,unitId:route.unitId,personId:route.personId,userId:route.userId||null,unitName:String(route.unitName||'Unidade').slice(0,120),extension:route.extension,endpoint:route.endpoint,mobile:route.mobile,phoneFormat:route.phoneFormat==='international'?'international':'legacy',password:route.password,enabled:route.enabled!==false};
}
async function fileRoutes(file,managed){
 if(!file)return [];
 try{
  const parsed=JSON.parse(await readFile(file,'utf8'));
  if(!Array.isArray(parsed?.routes))throw Error('Invalid NodeVoice route file');
  const rows=parsed.routes.map(row=>normalize(row,{managed}));
  // A partial parse must not turn the next write into silent data loss.
  if(rows.some(row=>row===null))throw Error('Invalid NodeVoice route entry');
  return rows;
 }catch(error){if(error.code==='ENOENT')return [];throw error;}
}

export function nodevoiceRouteStore({staticFile,managedFile}){
 if(!managedFile)throw Error('NODEVOICE_MANAGED_ROUTES_FILE is required');
 // Serialize read-modify-write operations in this API process. The current
 // installation runs one API worker; multi-worker deployment requires a
 // cross-process lock or a transactional store before it can be enabled.
 let pending=Promise.resolve();
 function exclusive(task){const next=pending.then(task,task);pending=next.catch(()=>{});return next;}
 async function managed(){return fileRoutes(managedFile,true);}
 async function write(routes){
  await mkdir(dirname(managedFile),{recursive:true,mode:0o700});
  const temp=`${managedFile}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  await writeFile(temp,JSON.stringify({version:1,routes})+'\n',{mode:0o600});
  await rename(temp,managedFile);
 }
 return {
  async routes(){return [...await fileRoutes(staticFile,false),...await managed()].filter(route=>route.enabled);},
  async stage(item){return exclusive(async()=>{
   if(!item||!uuid(item.requestId)||!uuid(item.tenantId)||!uuid(item.contextId)||!uuid(item.unitId)||!uuid(item.personId)||!/^[0-9]{1,6}$/.test(item.dialCode)||!/^[0-9]{8,15}$/.test(item.mobile))throw Error('Invalid NodeVoice provisioning item');
   const rows=await managed();const existing=rows.find(row=>row.requestId===item.requestId);if(existing)return existing;
   // Legacy routing has no authenticated origin context. Until scoped routing
   // is deployed, a dial code must identify exactly one route globally.
   const reserved=[...await fileRoutes(staticFile,false),...rows];
   if(reserved.some(row=>row.extension===item.dialCode))throw Object.assign(Error('Este ramal já está em uso.'),{status:409,code:'VOIP_DIAL_CONFLICT'});
   const route=normalize({requestId:item.requestId,tenantId:item.tenantId,contextId:item.contextId,unitId:item.unitId,personId:item.personId,userId:item.userId||null,unitName:item.unitName||item.name,extension:item.dialCode,endpoint:`nv-resident-${item.dialCode}`,mobile:item.mobile,phoneFormat:'international',password:randomBytes(32).toString('base64url'),enabled:false},{managed:true});
   if(!route)throw Error('Invalid generated NodeVoice route');await write([...rows,route]);return route;
  });},
  async provisioning(requestId){return (await managed()).find(route=>route.requestId===requestId)||null;},
  // Called only for a leased job, after matching all job identifiers. Active
  // routes are never renamed because doing so would disconnect a handset.
  async prepareProvisioning(job){return exclusive(async()=>{
   if(!job||!uuid(job.requestId)||!uuid(job.tenantId)||!uuid(job.contextId)||!uuid(job.unitId)||!uuid(job.personId)||!/^\d{1,6}$/.test(job.dialCode||''))throw Error('Invalid NodeVoice provisioning job');
   const rows=await managed(),route=rows.find(row=>row.requestId===job.requestId);
   if(!route||route.tenantId!==job.tenantId||route.contextId!==job.contextId||route.unitId!==job.unitId||route.personId!==job.personId||route.extension!==job.dialCode)throw Error('NodeVoice provisioning request mismatch');
   const scoped=`nv-r-${createHash('sha256').update(route.contextId.toLowerCase()).digest('hex').slice(0,24)}-${route.extension}`;
   // A prior completion can enable the file before the database commit or
   // response succeeds. Reuse the same scoped endpoint on a new lease; never
   // rename an active legacy endpoint.
   if(route.enabled&&route.endpoint!==scoped)throw Error('Cannot rename active route');
   if(route.endpoint!==scoped&&!/^nv-resident-[0-9]{1,6}$/.test(route.endpoint))throw Error('Unexpected NodeVoice endpoint');
   if([...await fileRoutes(staticFile,false),...rows].some(row=>row.requestId!==route.requestId&&row.endpoint===scoped))throw Error('NodeVoice endpoint conflict');
   if(route.endpoint!==scoped){route.endpoint=scoped;await write(rows)}
   return route;
  });},
  async activate(requestId){return exclusive(async()=>{const rows=await managed();let found=false;const next=rows.map(route=>{if(route.requestId!==requestId)return route;found=true;return {...route,enabled:true};});if(!found)throw Error('NodeVoice route secret unavailable');await write(next);return next.find(route=>route.requestId===requestId);});},
  async remove(requestId){return exclusive(async()=>{const rows=await managed();await write(rows.filter(route=>route.requestId!==requestId));});},
 };
}
