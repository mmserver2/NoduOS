-- Applied atomically by migrate-runtime; btree_gist is installed by migration 027.

CREATE TABLE cowork.commercial_settings (
 context_id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL,
 schedule jsonb NOT NULL DEFAULT '{}'::jsonb,
 cancellation jsonb NOT NULL DEFAULT '{}'::jsonb,
 sales_enabled boolean NOT NULL DEFAULT false,
 access_homologated boolean NOT NULL DEFAULT false,
 asaas_environment text CHECK (asaas_environment IN ('sandbox','production')),
 asaas_key_ciphertext jsonb,
 asaas_webhook_hash text,
 asaas_key_hint text,
 webhook_verified_at timestamptz,
 version integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);

CREATE TABLE cowork.bookings (
 id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 room_id uuid NOT NULL,
 type_id uuid NOT NULL,
 mode text NOT NULL CHECK(mode IN ('hour','half','full')),
 period tstzrange NOT NULL,
 blocked_period tstzrange NOT NULL,
 quoted_cents integer NOT NULL CHECK(quoted_cents>=100),
 contact_name text NOT NULL,
 contact_email text NOT NULL,
 contact_phone text NOT NULL,
 status text NOT NULL DEFAULT 'held' CHECK(status IN ('held','checkout_pending','confirmed','expired','cancelled','payment_review')),
 payment_status text NOT NULL DEFAULT 'not_created' CHECK(payment_status IN ('not_created','pending','paid','refund_pending','refunded','review')),
 access_status text NOT NULL DEFAULT 'not_requested' CHECK(access_status IN ('not_requested','pending','ready','failed','revocation_pending','revoked')),
 hold_expires_at timestamptz NOT NULL,
 checkout_id text,
 checkout_url text,
 idempotency_key uuid NOT NULL,
 fingerprint text NOT NULL,
 public_token_hash text NOT NULL,
 site_version integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (NOT isempty(period) AND NOT isempty(blocked_period) AND blocked_period @> period),
 UNIQUE(context_id,idempotency_key),
 UNIQUE(checkout_id),
 FOREIGN KEY(tenant_id,context_id,room_id) REFERENCES cowork.rooms(tenant_id,context_id,id),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
ALTER TABLE cowork.bookings ADD CONSTRAINT booking_room_no_overlap
 EXCLUDE USING gist(room_id WITH =,blocked_period WITH &&)
 WHERE(status IN ('held','checkout_pending','confirmed'));
CREATE INDEX cowork_booking_scope ON cowork.bookings(context_id,created_at DESC);
CREATE INDEX cowork_booking_expiration ON cowork.bookings(hold_expires_at) WHERE status IN ('held','checkout_pending');

CREATE TABLE cowork.payment_events (
 id text PRIMARY KEY,
 tenant_id uuid NOT NULL,
 context_id uuid NOT NULL,
 booking_id uuid,
 event_name text NOT NULL,
 payload jsonb NOT NULL,
 processed_at timestamptz,
 received_at timestamptz NOT NULL DEFAULT now(),
 error_code text,
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id),
 FOREIGN KEY(booking_id) REFERENCES cowork.bookings(id)
);
CREATE INDEX cowork_payment_events_pending ON cowork.payment_events(received_at) WHERE processed_at IS NULL;

DO $$DECLARE tab text;BEGIN
 FOREACH tab IN ARRAY ARRAY['commercial_settings','bookings','payment_events'] LOOP
  EXECUTE format('ALTER TABLE cowork.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY scope ON cowork.%I USING(tenant_id::text=current_setting(''app.tenant_id'',true) AND context_id::text=current_setting(''app.context_id'',true)) WITH CHECK(tenant_id::text=current_setting(''app.tenant_id'',true) AND context_id::text=current_setting(''app.context_id'',true))',tab);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE ON cowork.%I TO noduos_app',tab);
 END LOOP;
END $$;

-- Public webhook routing may identify a context, but never returns a credential.
CREATE FUNCTION cowork.webhook_scope(p_context uuid)
RETURNS TABLE(tenant_id uuid,context_id uuid,webhook_hash text)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog,cowork AS $$
 SELECT s.tenant_id,s.context_id,s.asaas_webhook_hash FROM cowork.commercial_settings s
 WHERE s.context_id=p_context AND s.asaas_webhook_hash IS NOT NULL
$$;
REVOKE ALL ON FUNCTION cowork.webhook_scope(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cowork.webhook_scope(uuid) TO noduos_app;

CREATE FUNCTION cowork.pending_work_scopes(p_limit integer DEFAULT 50)
RETURNS TABLE(tenant_id uuid,context_id uuid)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog,cowork AS $$
 SELECT x.tenant_id,x.context_id FROM (
  SELECT e.tenant_id,e.context_id FROM cowork.payment_events e WHERE e.processed_at IS NULL
  UNION
  SELECT b.tenant_id,b.context_id FROM cowork.bookings b WHERE b.status IN ('held','checkout_pending') AND b.hold_expires_at<=now()
 ) x LIMIT least(greatest(p_limit,1),100)
$$;
REVOKE ALL ON FUNCTION cowork.pending_work_scopes(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cowork.pending_work_scopes(integer) TO noduos_app;
