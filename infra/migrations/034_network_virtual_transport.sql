-- Additive rollout: existing installations retain their current routing.
ALTER TABLE ops.network_tunnels ADD COLUMN routing_mode text NOT NULL DEFAULT 'legacy';
ALTER TABLE ops.network_tunnels ADD COLUMN virtual_subnet cidr;
ALTER TABLE ops.network_tunnels ADD CONSTRAINT network_tunnels_routing_mode_check
 CHECK (routing_mode IN ('legacy','mapped'));
ALTER TABLE ops.network_tunnels ADD CONSTRAINT network_tunnels_virtual_check CHECK (
 (routing_mode='legacy' OR virtual_subnet IS NOT NULL) AND
 (virtual_subnet IS NULL OR (
 virtual_subnet <<= '10.200.0.0/15'::cidr AND masklen(virtual_subnet)=masklen(remote_subnet)
 AND masklen(remote_subnet) BETWEEN 23 AND 30 AND
 virtual_subnet= set_masklen(('10.200.0.0'::inet+
 (host(client_tunnel_address)::inet-'10.66.0.2'::inet)*512),masklen(remote_subnet))::cidr
 AND client_tunnel_address <<= '10.66.0.0/24'::cidr
 AND host(client_tunnel_address)::inet BETWEEN '10.66.0.2'::inet AND '10.66.0.254'::inet
 )));
ALTER TABLE ops.network_tunnels ADD CONSTRAINT network_tunnels_virtual_exclusion
 EXCLUDE USING gist (virtual_subnet inet_ops WITH &&) WHERE (virtual_subnet IS NOT NULL);
ALTER TABLE ops.network_tunnels DROP CONSTRAINT network_tunnels_tenant_id_context_id_remote_subnet_key;
CREATE UNIQUE INDEX network_tunnels_legacy_remote_idx ON ops.network_tunnels(tenant_id,context_id,remote_subnet)
 WHERE routing_mode='legacy';
CREATE UNIQUE INDEX network_tunnels_peer_key_idx ON ops.network_tunnels(peer_public_key)
 WHERE peer_public_key IS NOT NULL;
