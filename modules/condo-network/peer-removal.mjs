import {peerAllowedIps,transportSubnet} from './transport.mjs';
import {assertPeerIsolation} from './peer-activation.mjs';
const conflict=()=>{throw Object.assign(new Error('A configuração de rede diverge do túnel cadastrado; nenhuma remoção foi aplicada.'),{status:409,code:'TUNNEL_RUNTIME_CONFLICT'});};
export async function removeTunnelPeer({tunnel,interfaceName,wg,ip}){
 if(!/^wg[A-Za-z0-9_.-]{0,29}$/.test(interfaceName))conflict();
 const subnet=transportSubnet(tunnel),key=tunnel.peer_public_key;
 if(key&&!/^[A-Za-z0-9+/]{43}=$/.test(key))conflict();
 const lines=(await wg(['show',interfaceName,'dump'])).stdout.trim().split('\n').slice(1).map(l=>l.split('\t'));
 const peer=key?lines.find(p=>p[0]===key):null;
 if(peer&&(peer[1]!=='(none)'||peer[3].split(',').sort().join(',')!==peerAllowedIps(tunnel).split(',').sort().join(',')))conflict();
 // Do not delete a route being used by another peer, including an unmanaged one.
 assertPeerIsolation(lines.map(p=>({key:p[0],allowed:p[3].split(',').filter(a=>a!=='(none)')})),key,peerAllowedIps(tunnel));
 const routes=JSON.parse((await ip(['-j','route','show','exact',subnet])).stdout);
 if(!key&&routes.length)conflict();
 if(routes.length>1||routes.some(r=>r.dev!==interfaceName||r.gateway||r.nexthops||r.type&&r.type!=='unicast'))conflict();
 let peerRemoved=false,routeRemoved=false;
 const rollback=async()=>{
  if(peerRemoved){const args=['set',interfaceName,'peer',key,'allowed-ips',peer[3],'persistent-keepalive',peer[7]||'0'];if(peer[2]!=='(none)')args.push('endpoint',peer[2]);await wg(args);}
  if(routeRemoved)await ip(['route','add',subnet,'dev',interfaceName]);
 };
 try{
  if(routes.length){routeRemoved=true;await ip(['route','del',subnet,'dev',interfaceName]);}
  if(peer){peerRemoved=true;await wg(['set',interfaceName,'peer',key,'remove']);}
  return {rollback};
 }catch(error){try{await rollback();}catch{throw Object.assign(new Error('Confira a restauração do túnel antes de continuar.'),{status:502,code:'WIREGUARD_ROLLBACK_FAILED'});}throw error;}
}
