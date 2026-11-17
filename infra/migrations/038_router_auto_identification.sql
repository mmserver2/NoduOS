SET LOCAL lock_timeout='5s';
ALTER TABLE ops.network_tunnels ALTER COLUMN router_ip DROP NOT NULL;
ALTER TABLE ops.network_tunnels ADD COLUMN router_ip_auto boolean NOT NULL DEFAULT false;
ALTER TABLE ops.network_tunnels ADD CONSTRAINT network_router_required_for_peer CHECK(router_ip IS NOT NULL OR peer_public_key IS NULL);
