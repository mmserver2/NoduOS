import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

function range(value){
 const match=/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(value||'');
 if(!match||match[1].split('.').some(n=>Number(n)>255)||Number(match[2])<16||Number(match[2])>32)return null;
 const valueNumber=match[1].split('.').reduce((n,p)=>n*256+Number(p),0),size=2**(32-Number(match[2]));
 const first=Math.floor(valueNumber/size)*size;return {first,last:first+size-1};
}
export function validatePeers(rows){
 const keys=new Set(),ranges=[];
 for(const row of rows){
  const current=[range(row.client_tunnel_address),range(row.remote_subnet)];
  if(!/^[A-Za-z0-9+/]{43}=$/.test(row.peer_public_key||'')||current.some(r=>!r)||keys.has(row.peer_public_key))throw new Error('Invalid registered peer; no changes applied');
  for(const r of current){if(ranges.some(other=>r.first<=other.last&&other.first<=r.last))throw new Error('Conflicting registered peers; no changes applied');ranges.push(r);}
  keys.add(row.peer_public_key);
 }
 return rows;
}
export function restore({checkOnly=false}={}){
 const run=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:15000,stdio:['ignore','pipe','pipe']});
 // Reuse the registered tunnel. Never fall back to the real LAN for mapped
 // installations; that could select another customer's peer after a reboot.
 const sql="SELECT COALESCE(json_agg(t),'[]'::json) FROM (SELECT peer_public_key,client_tunnel_address,CASE WHEN routing_mode='mapped' THEN virtual_subnet ELSE remote_subnet END AS remote_subnet FROM ops.network_tunnels WHERE status IN ('active','connected') AND peer_public_key IS NOT NULL) t";
 const peers=validatePeers(JSON.parse(run('/usr/sbin/runuser',['-u','postgres','--','/usr/bin/psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-d','noduos','-c',sql])));
 // Preflight every route before changing any peer.
 for(const row of peers){
  const routes=JSON.parse(run('/usr/sbin/ip',['-j','route','show','exact',row.remote_subnet]));
  if(routes.some(r=>r.dev!=='wg0'||r.gateway))throw new Error('Route ownership conflict; no changes applied');
 }
 if(checkOnly){console.log(`WireGuard: ${peers.length} registered peer(s) validated; no changes applied.`);return;}
 for(const row of peers){
  run('/usr/bin/wg',['set','wg0','peer',row.peer_public_key,'allowed-ips',`${row.client_tunnel_address},${row.remote_subnet}`,'persistent-keepalive','25']);
  run('/usr/sbin/ip',['route','replace',row.remote_subnet,'dev','wg0']);
 }
 if(peers.length)run('/usr/bin/wg-quick',['save','wg0']);
 console.log(`WireGuard: ${peers.length} registered peer(s) restored and persisted.`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{if(process.argv.length>3||(process.argv[2]&&process.argv[2]!=='--check'))throw new Error('Invalid mode');restore({checkOnly:process.argv[2]==='--check'});}catch{console.error('WireGuard recovery failed; check database, interface and registered network configuration.');process.exitCode=1;}
}
