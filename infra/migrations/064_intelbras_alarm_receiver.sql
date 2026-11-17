-- IsecNet panels initiate a TCP session with the receiver.  The configuration
-- is intentionally separate from ops.devices: a device can be inventoried
-- before it is allowed to report events, and physical commands remain disabled
-- until a later, explicitly approved capability release.
CREATE TABLE IF NOT EXISTS ops.alarm_panel_configs (
  device_id uuid PRIMARY KEY REFERENCES ops.devices(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  context_id uuid NOT NULL,
  condominium_id uuid NOT NULL REFERENCES ops.condominiums(id),
  receiver_account text NOT NULL CHECK (receiver_account ~ '^[0-9]{4}$'),
  receiver_enabled boolean NOT NULL DEFAULT false,
  expected_model text NOT NULL CHECK (char_length(expected_model) BETWEEN 1 AND 120),
  expected_model_code integer,
  connection_state text NOT NULL DEFAULT 'prepared' CHECK (connection_state IN ('prepared','awaiting_panel','connected','protocol_error','disabled')),
  last_connected_at timestamptz,
  last_event_at timestamptz,
  last_error text,
  created_by uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,context_id) REFERENCES core.contexts(tenant_id,id),
  FOREIGN KEY (tenant_id,context_id,condominium_id) REFERENCES ops.condominiums(tenant_id,context_id,id),
  UNIQUE (tenant_id,context_id,condominium_id,receiver_account)
);
CREATE INDEX IF NOT EXISTS alarm_panel_configs_scope_idx ON ops.alarm_panel_configs(tenant_id,context_id,condominium_id,created_at DESC);

CREATE TABLE IF NOT EXISTS ops.alarm_receiver_observations (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  context_id uuid NOT NULL,
  condominium_id uuid NOT NULL REFERENCES ops.condominiums(id),
  device_id uuid NOT NULL REFERENCES ops.devices(id) ON DELETE CASCADE,
  observed_at timestamptz NOT NULL DEFAULT now(),
  source_address inet NOT NULL,
  state text NOT NULL CHECK (state IN ('connected','frame','closed','protocol_error','rejected')),
  protocol text NOT NULL DEFAULT 'intelbras-isecnet',
  payload_sha256 text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  FOREIGN KEY (tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS alarm_receiver_observations_scope_time_idx ON ops.alarm_receiver_observations(tenant_id,context_id,device_id,observed_at DESC);

ALTER TABLE ops.alarm_panel_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.alarm_panel_configs FORCE ROW LEVEL SECURITY;
ALTER TABLE ops.alarm_receiver_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.alarm_receiver_observations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_context_isolation ON ops.alarm_panel_configs;
CREATE POLICY tenant_context_isolation ON ops.alarm_panel_configs
  USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true))
  WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
DROP POLICY IF EXISTS tenant_context_isolation ON ops.alarm_receiver_observations;
CREATE POLICY tenant_context_isolation ON ops.alarm_receiver_observations
  USING (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true))
  WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));

-- The receiver runs without an interactive user session.  This narrow function
-- resolves only a panel already configured for the source WireGuard peer.
CREATE OR REPLACE FUNCTION core.get_alarm_receiver_candidates(p_source inet)
RETURNS TABLE(device_id uuid,tenant_id uuid,context_id uuid,condominium_id uuid,receiver_account text,expected_model text,expected_model_code integer)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog,core,ops AS $$
 SELECT p.device_id,p.tenant_id,p.context_id,p.condominium_id,p.receiver_account,p.expected_model,p.expected_model_code
 FROM ops.alarm_panel_configs p
 JOIN ops.network_tunnels t ON t.tenant_id=p.tenant_id AND t.context_id=p.context_id AND t.condominium_id=p.condominium_id
 WHERE p.receiver_enabled AND p.connection_state<>'disabled'
   AND t.status IN ('active','connected')
   AND p_source <<= t.client_tunnel_address
 ORDER BY p.created_at ASC
$$;
ALTER FUNCTION core.get_alarm_receiver_candidates(inet) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.get_alarm_receiver_candidates(inet) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.get_alarm_receiver_candidates(inet) TO noduos_app;

CREATE OR REPLACE FUNCTION core.record_alarm_receiver_observation(
  p_device_id uuid,p_source inet,p_state text,p_payload_sha256 text,p_details jsonb DEFAULT '{}'::jsonb
) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
 WITH panel AS (
   SELECT p.device_id,p.tenant_id,p.context_id,p.condominium_id
   FROM ops.alarm_panel_configs p JOIN ops.network_tunnels t ON t.tenant_id=p.tenant_id AND t.context_id=p.context_id AND t.condominium_id=p.condominium_id
   WHERE p.device_id=p_device_id AND p.receiver_enabled AND p.connection_state<>'disabled' AND p_source <<= t.client_tunnel_address LIMIT 1
 ), observation AS (
   INSERT INTO ops.alarm_receiver_observations(id,tenant_id,context_id,condominium_id,device_id,source_address,state,payload_sha256,details)
   SELECT gen_random_uuid(),tenant_id,context_id,condominium_id,device_id,p_source,p_state,p_payload_sha256,COALESCE(p_details,'{}'::jsonb) FROM panel RETURNING device_id
 ), configuration AS (
   UPDATE ops.alarm_panel_configs p SET connection_state=CASE WHEN p_state='protocol_error' THEN 'protocol_error' WHEN p_state='connected' THEN 'connected' ELSE p.connection_state END,
     last_connected_at=CASE WHEN p_state='connected' THEN now() ELSE p.last_connected_at END,last_event_at=CASE WHEN p_state='frame' THEN now() ELSE p.last_event_at END,
     last_error=CASE WHEN p_state='protocol_error' THEN left(COALESCE(p_details->>'reason','Erro de protocolo'),240) ELSE NULL END,updated_at=now()
   FROM panel WHERE p.device_id=panel.device_id RETURNING p.device_id
 ), device AS (
   UPDATE ops.devices d SET status=CASE WHEN p_state IN ('connected','frame') THEN 'online' WHEN p_state='protocol_error' THEN 'warning' ELSE d.status END,updated_at=now()
   FROM panel WHERE d.id=panel.device_id RETURNING d.id
 ) SELECT EXISTS(SELECT 1 FROM panel)
$$;
ALTER FUNCTION core.record_alarm_receiver_observation(uuid,inet,text,text,jsonb) OWNER TO noduos_owner;
REVOKE ALL ON FUNCTION core.record_alarm_receiver_observation(uuid,inet,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.record_alarm_receiver_observation(uuid,inet,text,text,jsonb) TO noduos_app;

GRANT SELECT,INSERT,UPDATE,DELETE ON ops.alarm_panel_configs TO noduos_app;
GRANT SELECT ON ops.alarm_receiver_observations TO noduos_app;
