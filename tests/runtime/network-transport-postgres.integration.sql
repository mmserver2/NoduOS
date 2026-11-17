\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE original ops.network_tunnels%ROWTYPE; a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); failed boolean;
BEGIN
 SELECT * INTO STRICT original FROM ops.network_tunnels ORDER BY created_at LIMIT 1;
 IF original.routing_mode<>'legacy' OR original.virtual_subnet IS NOT NULL THEN RAISE EXCEPTION 'Legacy changed'; END IF;
 INSERT INTO ops.network_tunnels(id,tenant_id,context_id,condominium_id,name,interface_name,client_tunnel_address,remote_subnet,router_ip,status,created_by,routing_mode,virtual_subnet)
 VALUES(a,original.tenant_id,original.context_id,original.condominium_id,'Synthetic isolation A','wg-test-a','10.66.0.250/32',original.remote_subnet,original.router_ip,'prepared',original.created_by,'mapped',set_masklen('10.200.0.0'::inet+(250-2)*512,masklen(original.remote_subnet))::cidr),
 (b,original.tenant_id,original.context_id,original.condominium_id,'Synthetic isolation B','wg-test-b','10.66.0.251/32',original.remote_subnet,original.router_ip,'prepared',original.created_by,'mapped',set_masklen('10.200.0.0'::inet+(251-2)*512,masklen(original.remote_subnet))::cidr);
 failed:=false;
 BEGIN
  UPDATE ops.network_tunnels SET virtual_subnet=(SELECT virtual_subnet FROM ops.network_tunnels WHERE id=a) WHERE id=b;
 EXCEPTION WHEN check_violation OR exclusion_violation THEN failed:=true;
 END;
 IF NOT failed THEN RAISE EXCEPTION 'Foreign alias accepted'; END IF;
 failed:=false;
 BEGIN UPDATE ops.network_tunnels SET routing_mode='mapped',virtual_subnet=NULL WHERE id=a;
 EXCEPTION WHEN check_violation THEN failed:=true;
 END;
 IF NOT failed THEN RAISE EXCEPTION 'Missing mapped network accepted'; END IF;
 PERFORM set_config('app.tenant_id',gen_random_uuid()::text,true);
 PERFORM set_config('app.context_id',gen_random_uuid()::text,true);
 EXECUTE 'SET LOCAL ROLE noduos_app';
 IF EXISTS(SELECT 1 FROM ops.network_tunnels WHERE id IN (a,b)) THEN RAISE EXCEPTION 'RLS leak'; END IF;
 EXECUTE 'RESET ROLE';
 RAISE NOTICE 'PASS: repeated LAN, reserved aliases, validation and RLS';
END $$;
ROLLBACK;
