import {readFile,mkdir,writeFile,rename,unlink} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {dirname,isAbsolute} from 'node:path';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function valid(d){return d&&uuid.test(d.tenantId||'')&&uuid.test(d.contextId||'')&&uuid.test(d.userId||'')&&/^nv-[a-z0-9-]{1,40}$/.test(d.endpoint||'')&&typeof d.password==='string'&&d.password.length>=24&&typeof d.enabled==='boolean'}
export function deskStore(file){
 if(typeof file!=='string'||!isAbsolute(file))throw Error('INVALID_DESK_PATH');
 let pending=Promise.resolve();
 function exclusive(fn){const next=pending.then(fn,fn);pending=next.catch(()=>{});return next}
 async function read(){
  let data;
  try{data=JSON.parse(await readFile(file,'utf8'))}catch(e){if(e.code==='ENOENT')return [];throw e}
  // Previous versions stored a single desk object. Import it in memory and
  // preserve its endpoint and secret when a new site is added.
  const rows=Array.isArray(data?.desks)?data.desks:[{...data,enabled:data.enabled!==false,legacyPilot:true}];
  if(rows.some(d=>!valid(d)))throw Error('INVALID_DESK_DATA');
  if(new Set(rows.map(d=>d.endpoint)).size!==rows.length)throw Error('DUPLICATE_DESK_ENDPOINT');
  if(rows.filter(d=>d.legacyPilot===true).length>1)throw Error('DUPLICATE_LEGACY_DESK');
  return rows;
 }
 async function write(rows){
  await mkdir(dirname(file),{recursive:true,mode:0o700});
  const tmp=`${file}.${randomBytes(8).toString('hex')}.tmp`;
  try{await writeFile(tmp,JSON.stringify({version:1,desks:rows})+'\n',{mode:0o600,flag:'wx'});await rename(tmp,file)}
  finally{try{await unlink(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
 }
 return {
  list:read,
  async insert(desk){return exclusive(async()=>{
   if(!valid(desk))throw Error('INVALID_DESK_DATA');
   const rows=await read();
   if(rows.some(d=>d.endpoint===desk.endpoint||(d.tenantId===desk.tenantId&&d.contextId===desk.contextId&&d.userId===desk.userId)))throw Error('DESK_CONFLICT');
   rows.push(desk);await write(rows);return desk;
  })},
  async activate(endpoint,isEligible){return exclusive(async()=>{
   if(!/^nv-d-[0-9a-f]{32}$/.test(endpoint||'')||typeof isEligible!=='function')throw Error('INVALID_DESK_DATA');
   const rows=await read(),matches=rows.filter(d=>d.endpoint===endpoint);
   if(matches.length!==1)throw Error('DESK_NOT_FOUND');
   const desk=matches[0];
   if(!uuid.test(desk.approvedBy||'')||!await isEligible(desk))throw Error('DESK_USER_NOT_ELIGIBLE');
   if(!desk.enabled){desk.enabled=true;await write(rows)}
   return {id:desk.id,endpoint:desk.endpoint,enabled:true};
  })},
  async put(desk){return exclusive(async()=>{
   if(!valid(desk))throw Error('INVALID_DESK_DATA');
   const rows=await read(),matches=rows.filter(d=>d.tenantId===desk.tenantId&&d.contextId===desk.contextId&&d.userId===desk.userId);
   if(matches.length>1||rows.some(d=>d.endpoint===desk.endpoint&&!matches.includes(d)))throw Error('DESK_CONFLICT');
   if(matches.length===1)rows[rows.indexOf(matches[0])]=desk;else rows.push(desk);
   await write(rows);return desk;
  })}
 };
}
