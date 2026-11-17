import {allocatedVirtualSubnet} from '../../../modules/condo-network/transport.mjs';
// The global UNIQUE constraint arbitrates allocation even across RLS boundaries.
// Never read or expose another customer's tunnels, nor update a conflicting row.
export async function insertAllocatedTunnel(client, tunnel) {
  for (let host = 2; host < 255; host++) {
    const result = await client.query(
      `INSERT INTO ops.network_tunnels
       (id,tenant_id,context_id,condominium_id,name,interface_name,client_tunnel_address,remote_subnet,router_ip,status,created_by,routing_mode,virtual_subnet,router_ip_auto)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'prepared',$10,$11,$12,$13)
       ON CONFLICT (client_tunnel_address) DO NOTHING RETURNING *`,
      [tunnel.id,tunnel.tenantId,tunnel.contextId,tunnel.condominiumId,tunnel.name,
       tunnel.interfaceName,`10.66.0.${host}/32`,tunnel.remoteSubnet,tunnel.routerIp,tunnel.userId,
       tunnel.routingMode||'legacy',tunnel.routingMode==='mapped'?allocatedVirtualSubnet(`10.66.0.${host}/32`,tunnel.remoteSubnet):null,tunnel.routerIp==null]
    );
    if (result.rowCount) return result.rows[0];
  }
  return null;
}
