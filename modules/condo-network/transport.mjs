import {ipv4Number,networkRange} from './runtime.mjs';

export const VIRTUAL_NETWORK_POOL='10.200.0.0/15';
const invalid=()=>{throw Object.assign(new Error('Endereçamento do túnel inválido'),{status:409,code:'TUNNEL_ADDRESS_INVALID'});};
const dotted=n=>[24,16,8,0].map(shift=>(n>>>shift)&255).join('.');

// Each allocated WireGuard host owns one /23 slot, large enough for every
// supported customer network (/23.. /30). Never derive a route from a label.
export function allocatedVirtualSubnet(clientAddress,remoteSubnet){
 const client=networkRange(clientAddress),remote=networkRange(remoteSubnet);
 const first=ipv4Number('10.66.0.2'),last=ipv4Number('10.66.0.254');
 if(!client||client.prefix!==32||client.address<first||client.address>last||!remote||remote.prefix<23||remote.prefix>30||remote.address!==remote.first)invalid();
 return `${dotted(networkRange(VIRTUAL_NETWORK_POOL).first+(client.address-first)*512)}/${remote.prefix}`;
}

export function transportSubnet(tunnel){
 if(!tunnel||!['legacy','mapped'].includes(tunnel.routing_mode||'legacy'))invalid();
 const remote=networkRange(tunnel.remote_subnet);
 if(!remote||remote.address!==remote.first||remote.prefix<23||remote.prefix>30)invalid();
 if(tunnel.routing_mode!=='mapped')return tunnel.remote_subnet;
 const mapped=networkRange(tunnel.virtual_subnet),pool=networkRange(VIRTUAL_NETWORK_POOL);
 if(!mapped||mapped.prefix!==remote.prefix||mapped.address!==mapped.first||mapped.first<pool.first||mapped.last>pool.last||
    tunnel.virtual_subnet!==allocatedVirtualSubnet(tunnel.client_tunnel_address,tunnel.remote_subnet))invalid();
 return tunnel.virtual_subnet;
}

export function transportAddress(tunnel,address,{reverse=false}={}){
 const subnet=transportSubnet(tunnel),remote=networkRange(tunnel.remote_subnet),mapped=networkRange(subnet);
 const source=reverse?mapped:remote,target=reverse?remote:mapped,value=ipv4Number(address);
 if(value===null||value<=source.first||value>=source.last)invalid();
 return dotted(target.first+value-source.first);
}

export function peerAllowedIps(tunnel){
 const client=networkRange(tunnel.client_tunnel_address);
 if(!client||client.prefix!==32)invalid();
 return `${tunnel.client_tunnel_address},${transportSubnet(tunnel)}`;
}

// Lookup is always by authorized device ID, tenant and context. The caller's
// IP is never used to select a customer, and the returned IP is not persisted.
export async function resolveDeviceAddress(client,scope,deviceId){
 const result=await client.query(`SELECT host(d.ip_address) AS ip_address,t.remote_subnet,
 t.virtual_subnet,t.routing_mode,t.client_tunnel_address
 FROM ops.devices d LEFT JOIN LATERAL (
   SELECT remote_subnet,virtual_subnet,routing_mode,client_tunnel_address
   FROM ops.network_tunnels WHERE tenant_id=d.tenant_id AND context_id=d.context_id
   AND condominium_id=d.condominium_id ORDER BY created_at DESC LIMIT 1
 ) t ON true WHERE d.id=$1 AND d.tenant_id=$2 AND d.context_id=$3`,[deviceId,scope.tenantId,scope.contextId]);
 const row=result.rows[0];
 if(!row)throw Object.assign(new Error('Equipamento não encontrado'),{status:404,code:'NOT_FOUND'});
 if(!row.ip_address)return null;
 return row.routing_mode==='mapped'?transportAddress(row,row.ip_address):row.ip_address;
}
