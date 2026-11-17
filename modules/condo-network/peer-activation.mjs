import {networkRange} from './runtime.mjs';
import {peerAllowedIps,transportSubnet} from './transport.mjs';

const conflict=()=>{throw Object.assign(new Error('Endereçamento já utilizado por outro túnel; nenhuma alteração aplicada'),{status:409,code:'TUNNEL_ROUTE_CONFLICT'});};
export function assertPeerIsolation(peers,key,allowed){
 const wanted=allowed.split(',').map(networkRange);
 if(wanted.some(x=>!x))conflict();
 for(const peer of peers){
  if(peer.key===key)continue;
  for(const cidr of peer.allowed){
   const range=networkRange(cidr);if(!range)conflict();
   if(wanted.some(w=>w.first<=range.last&&range.first<=w.last))conflict();
  }
 }
}

// No shell. The caller serializes this operation with its database transaction.
// Snapshot runtime before mutation, and return rollback for a later DB failure.
export async function syncTunnelPeer({tunnel,publicKey,interfaceName,wg,ip}){
 if(!/^[A-Za-z0-9+/]{43}=$/.test(publicKey)||!/^wg[A-Za-z0-9_.-]{0,29}$/.test(interfaceName))conflict();
 const text=(await wg(['show',interfaceName,'allowed-ips'])).stdout;
 const peers=text.trim().split('\n').filter(Boolean).map(line=>{
  const [key,...parts]=line.trim().split(/\s+/);return {key,allowed:parts.join('').split(',').filter(x=>x&&x!=='(none)')};
 });
 const before=peers.find(p=>p.key===publicKey);
 if(before&&publicKey!==tunnel.peer_public_key)conflict();
 if(tunnel.peer_public_key&&tunnel.peer_public_key!==publicKey)conflict();
 const allowed=peerAllowedIps(tunnel),subnet=transportSubnet(tunnel);
 assertPeerIsolation(peers,publicKey,allowed);
 const routes=JSON.parse((await ip(['-j','route','show','exact',subnet])).stdout);
 if(routes.some(r=>r.dev!==interfaceName||r.gateway||r.type&&r.type!=='unicast'))conflict();
 let peerChanged=false,routeAdded=false;
 const rollback=async()=>{
  if(routeAdded)await ip(['route','del',subnet,'dev',interfaceName]);
  if(peerChanged)await wg(before?['set',interfaceName,'peer',publicKey,'allowed-ips',before.allowed.join(',')||'','persistent-keepalive','25']:['set',interfaceName,'peer',publicKey,'remove']);
 };
 try{
  // Mark before awaiting: a timeout may have applied the command.
  peerChanged=true;
  await wg(['set',interfaceName,'peer',publicKey,'allowed-ips',allowed,'persistent-keepalive','25']);
  if(!routes.length){routeAdded=true;await ip(['route','add',subnet,'dev',interfaceName]);}
  return {rollback};
 }catch(error){try{await rollback();}catch{throw Object.assign(new Error('Falha de sincronização; restauração de rede precisa ser conferida'),{status:502,code:'WIREGUARD_ROLLBACK_FAILED'});}throw error;}
}
