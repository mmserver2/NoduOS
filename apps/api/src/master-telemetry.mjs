import {cpus, hostname, loadavg, networkInterfaces, uptime} from 'node:os';
import {readFile, statfs} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const run=promisify(execFile);
const byte=(value)=>Number.isFinite(Number(value))?Number(value):0;
const pct=(used,total)=>total>0?Math.round(used/total*100):null;

export function wireguardPeers(dump){
  const peers=new Map();
  for(const line of String(dump||'').trim().split('\n').slice(1)){
    const c=line.split('\t');
    if(c.length<7)continue;
    const handshake=byte(c[4]);
    peers.set(c[0],{lastHandshakeAt:handshake?new Date(handshake*1000).toISOString():null,handshakeAgeSeconds:handshake?Math.max(0,Math.floor(Date.now()/1000)-handshake):null,rxBytes:byte(c[5]),txBytes:byte(c[6]),connected:handshake>0&&Date.now()/1000-handshake<180});
  }
  return peers;
}

async function memory(){
  const raw=await readFile('/proc/meminfo','utf8');
  const values=Object.fromEntries([...raw.matchAll(/^(\w+):\s+(\d+) kB$/gm)].map(m=>[m[1],Number(m[2])*1024]));
  const total=values.MemTotal||0,available=values.MemAvailable||0;
  return {totalBytes:total,usedBytes:Math.max(0,total-available),usedPercent:pct(total-available,total),swapTotalBytes:values.SwapTotal||0,swapUsedBytes:Math.max(0,(values.SwapTotal||0)-(values.SwapFree||0))};
}

async function cpuSample(){
  const line=(await readFile('/proc/stat','utf8')).split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
  return {total:line.reduce((a,b)=>a+b,0),idle:(line[3]||0)+(line[4]||0)};
}

async function cpuUsage(){
  const first=await cpuSample();
  await new Promise(resolve=>setTimeout(resolve,200));
  const second=await cpuSample();
  const total=second.total-first.total;
  return total>0?Math.max(0,Math.min(100,Math.round((1-(second.idle-first.idle)/total)*100))):null;
}

async function disk(){
  const paths=['/','/opt/noduos'];
  const rows=[];
  for(const mount of paths){
    try{const s=await statfs(mount);const total=s.blocks*s.bsize,available=s.bavail*s.bsize;
      if(!rows.some(row=>row.totalBytes===total&&row.availableBytes===available))rows.push({mount,totalBytes:total,availableBytes:available,usedPercent:pct(total-available,total)});
    }catch{ /* optional mount */ }
  }
  return rows;
}

async function network(){
  const raw=await readFile('/proc/net/dev','utf8');
  const addresses=networkInterfaces();
  return raw.split('\n').slice(2).map(line=>{
    const [name,rest]=line.trim().split(':');
    if(!rest||name==='lo')return null;
    const v=rest.trim().split(/\s+/).map(Number);
    const ips=(addresses[name]||[]).filter(item=>item.family==='IPv4'&&!item.internal).map(item=>item.address);
    return {name,ipv4:ips,rxBytes:v[0]||0,rxErrors:v[2]||0,txBytes:v[8]||0,txErrors:v[10]||0};
  }).filter(Boolean);
}

function sanitizeMessage(message){
  let value=String(message||'');
  try{const parsed=JSON.parse(value);if(parsed&&typeof parsed==='object'){
    // Only operational metadata from our structured API logs is allowed through.
    return [parsed.event,parsed.method,parsed.path?.split('?')[0],parsed.status,parsed.durationMs!==undefined?`${parsed.durationMs} ms`:null].filter(x=>x!==undefined&&x!==null).join(' · ').slice(0,240);
  }}catch{ /* systemd message */ }
  value=value.replace(/(?:[a-z][a-z0-9+.-]*:\/\/)?[^\s:@/]+:[^\s@/]+@/gi,'[credenciais]@').replace(/\b(?:Bearer|password|senha|token|secret|key)\s*[:=]\s*[^\s,;]+/gi,'[redigido]');
  return value.slice(0,240);
}

export async function recentServiceLogs(){
  const units=['noduos-api.service','noduos-go2rtc.service','postgresql@18-main.service','wg-quick@wg0.service'];
  const args=units.flatMap(unit=>['-u',unit]);
  try{
    const {stdout}=await run('/usr/bin/journalctl',[...args,'-n','60','--since','-2 hours','--no-pager','--output=json'],{timeout:4000,maxBuffer:256*1024});
    return stdout.split('\n').filter(Boolean).map(line=>{try{const item=JSON.parse(line);return {at:new Date(Number(item.__REALTIME_TIMESTAMP)/1000).toISOString(),service:item._SYSTEMD_UNIT||item.SYSLOG_IDENTIFIER||'sistema',level:Number(item.PRIORITY)<=3?'error':Number(item.PRIORITY)<=4?'warning':'info',message:sanitizeMessage(item.MESSAGE)};}catch{return null;}}).filter(Boolean).slice(-50).reverse();
  }catch{return [];}
}

export async function localServerSnapshot(){
  const [memoryInfo,diskInfo,networkInfo,cpuPercent]=await Promise.all([memory(),disk(),network(),cpuUsage()]);
  const cores=cpus();
  return {name:'NodeOS',status:'online',host:hostname(),sampledAt:new Date().toISOString(),uptimeSeconds:Math.floor(uptime()),cpu:{model:cores[0]?.model||'Não identificado',cores:cores.length,usedPercent:cpuPercent,load:loadavg().map(n=>Number(n.toFixed(2)))},memory:memoryInfo,disks:diskInfo,network:networkInfo};
}

export async function nodeVoiceSnapshot(){
  const base='/opt/noduos/shared/secrets/device-credentials';
  const host=process.env.NODEVOICE_TELEMETRY_HOST||'10.0.0.118';
  if(!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host))return {name:'NodeVoice',status:'unconfigured',reason:'Endereço de telemetria inválido.'};
  try{
    const {stdout}=await run('/usr/bin/ssh',['-T','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes','-o',`UserKnownHostsFile=${base}/nodevoice-telemetry-known-hosts`,'-o','ConnectTimeout=3','-o','LogLevel=ERROR','-i',`${base}/nodevoice-telemetry-key`,`nodevoice@${host}`],{timeout:5500,maxBuffer:65536});
    const value=JSON.parse(stdout);
    if(!value.cpu||!value.memory)throw new Error('incomplete');
    return {name:'NodeVoice',status:'online',sampledAt:new Date().toISOString(),host:String(value.host||'NodeVoice').slice(0,80),uptimeSeconds:byte(value.uptimeSeconds),cpu:value.cpu,memory:value.memory,disks:Array.isArray(value.disks)?value.disks:[],network:Array.isArray(value.network)?value.network:[],temperatureC:Number.isFinite(value.temperatureC)?value.temperatureC:null,services:value.services||{}};
  }catch{return {name:'NodeVoice',status:'unavailable',reason:'Sem resposta da telemetria segura do NodeVoice.'};}
}

export async function nodeVisionSnapshot(){
  const configured=process.env.NODEVISION_TELEMETRY_URL;
  if(!configured){
    const host=process.env.NODEVISION_TELEMETRY_HOST;
    const key=process.env.NODEVISION_TELEMETRY_KEY;
    if(!host||!key)return {name:'NodeVision',status:'unconfigured',reason:'Fonte de telemetria ainda não configurada.'};
    if(!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)||!key.startsWith('/etc/noduos/'))return {name:'NodeVision',status:'unconfigured',reason:'Configuração de telemetria inválida.'};
    try{
      const {stdout}=await run('/usr/bin/ssh',['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile=/etc/noduos/nodevision_known_hosts','-o','ConnectTimeout=3','-o','LogLevel=ERROR','-i',key,`nodevision@${host}`],{timeout:5500,maxBuffer:65536});
      const payload=JSON.parse(stdout);
      if(!payload.cpu||!payload.memory)throw new Error('incomplete');
      return {name:'NodeVision',status:'online',sampledAt:new Date().toISOString(),host:String(payload.host||'NodeVision').slice(0,80),uptimeSeconds:byte(payload.uptimeSeconds),cpu:payload.cpu,memory:payload.memory,disks:Array.isArray(payload.disks)?payload.disks:[],network:Array.isArray(payload.network)?payload.network:[],logs:Array.isArray(payload.logs)?payload.logs.slice(-20):[]};
    }catch{return {name:'NodeVision',status:'unavailable',reason:'A conexão segura com o NodeVision não respondeu.'};}
  }
  let endpoint;
  try{endpoint=new URL(configured);if(endpoint.protocol!=='https:'&&!(endpoint.protocol==='http:'&&['127.0.0.1','localhost'].includes(endpoint.hostname)))throw new Error('unsafe endpoint');}
  catch{return {name:'NodeVision',status:'unconfigured',reason:'Endereço de telemetria inválido.'};}
  try{
    const headers={};if(process.env.NODEVISION_TELEMETRY_TOKEN)headers.authorization=`Bearer ${process.env.NODEVISION_TELEMETRY_TOKEN}`;
    const response=await fetch(endpoint,{headers,signal:AbortSignal.timeout(3500)});
    if(!response.ok)throw new Error(`HTTP ${response.status}`);
    const payload=await response.json();
    if(!payload||typeof payload!=='object'||!payload.cpu||!payload.memory)throw new Error('Resposta incompleta');
    return {name:'NodeVision',status:'online',sampledAt:new Date().toISOString(),host:String(payload.host||'NodeVision').slice(0,80),uptimeSeconds:byte(payload.uptimeSeconds),cpu:payload.cpu,memory:payload.memory,disks:Array.isArray(payload.disks)?payload.disks:[],network:Array.isArray(payload.network)?payload.network:[]};
  }catch{return {name:'NodeVision',status:'unavailable',reason:'Sem resposta da fonte de telemetria.'};}
}
