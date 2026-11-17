-- One independent Asaas account per master, partner, or organization.
CREATE SCHEMA IF NOT EXISTS finance;
CREATE TABLE finance.accounts (
 tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 environment text NOT NULL CHECK (environment IN ('sandbox','production')),
 key_ciphertext jsonb NOT NULL, key_hint text NOT NULL,
 webhook_hash text NOT NULL CHECK(length(webhook_hash)=64), webhook_verified_at timestamptz,
 snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
 last_sync_at timestamptz, last_error text,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,context_id),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
REVOKE ALL ON finance.accounts FROM PUBLIC;

CREATE TABLE finance.charges (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 request_hash text NOT NULL, provider_id text, customer_id text,
 target_context_id uuid, source_kind text NOT NULL DEFAULT 'manual' CHECK(source_kind IN ('manual','person','flat_stay','cowork_booking')), source_id uuid,
 status text NOT NULL DEFAULT 'creating',
 billing_type text NOT NULL CHECK(billing_type IN ('PIX','BOLETO','CREDIT_CARD','UNDEFINED')),
 amount numeric(12,2) NOT NULL CHECK(amount>0), due_date date NOT NULL,
 description text NOT NULL, customer_name text NOT NULL, customer_document text NOT NULL,
 customer_email text, invoice_url text, created_by uuid NOT NULL REFERENCES core.users(id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), last_event_at timestamptz,
 UNIQUE(tenant_id,context_id,id), UNIQUE(tenant_id,context_id,provider_id),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id),
 FOREIGN KEY(tenant_id,target_context_id) REFERENCES core.contexts(tenant_id,id),
 CHECK((source_kind='manual' AND source_id IS NULL) OR (source_kind<>'manual' AND source_id IS NOT NULL))
);
CREATE INDEX charges_scope_time_idx ON finance.charges(tenant_id,context_id,created_at DESC);
ALTER TABLE finance.charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.charges FORCE ROW LEVEL SECURITY;
CREATE POLICY finance_charges_scope ON finance.charges
 USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true))
 WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,UPDATE ON finance.charges TO noduos_app;

CREATE FUNCTION finance.check_charge_relationship() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,finance,core,ops,flat,cowork AS $$
DECLARE source_kind text;
BEGIN
 SELECT kind INTO source_kind FROM core.contexts WHERE tenant_id=NEW.tenant_id AND id=NEW.context_id;
 IF source_kind IN ('master','partner') THEN
  IF NEW.target_context_id IS NULL OR NOT EXISTS(SELECT 1 FROM core.contexts c WHERE c.tenant_id=NEW.tenant_id AND c.id=NEW.target_context_id AND c.parent_id=NEW.context_id AND c.status='active' AND c.deleted_at IS NULL) THEN RAISE EXCEPTION 'Billing target must be an active direct child' USING ERRCODE='23514'; END IF;
  IF NEW.source_kind<>'manual' THEN RAISE EXCEPTION 'Hierarchy invoice source invalid' USING ERRCODE='23514'; END IF;
 ELSIF source_kind='organization' THEN
  IF NEW.target_context_id IS NOT NULL THEN RAISE EXCEPTION 'Organization charges external customers' USING ERRCODE='23514'; END IF;
  IF NEW.source_kind='person' AND NOT EXISTS(SELECT 1 FROM ops.people p WHERE p.tenant_id=NEW.tenant_id AND p.context_id=NEW.context_id AND p.id=NEW.source_id) THEN RAISE EXCEPTION 'Person outside financial context' USING ERRCODE='23514'; END IF;
  IF NEW.source_kind='flat_stay' AND NOT EXISTS(SELECT 1 FROM flat.stays s WHERE s.tenant_id=NEW.tenant_id AND s.context_id=NEW.context_id AND s.id=NEW.source_id AND s.status<>'cancelled') THEN RAISE EXCEPTION 'Stay outside financial context' USING ERRCODE='23514'; END IF;
  IF NEW.source_kind='cowork_booking' AND NOT EXISTS(SELECT 1 FROM cowork.bookings b WHERE b.tenant_id=NEW.tenant_id AND b.context_id=NEW.context_id AND b.id=NEW.source_id AND b.status NOT IN ('cancelled','expired') AND b.checkout_id IS NULL) THEN RAISE EXCEPTION 'Booking outside financial context or already in checkout' USING ERRCODE='23514'; END IF;
 ELSE RAISE EXCEPTION 'Financial context invalid' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER charge_relationship BEFORE INSERT OR UPDATE OF target_context_id,source_kind,source_id ON finance.charges FOR EACH ROW EXECUTE FUNCTION finance.check_charge_relationship();

CREATE TABLE finance.events (
 tenant_id uuid NOT NULL, context_id uuid NOT NULL, event_id text NOT NULL,
 event_type text NOT NULL, provider_id text NOT NULL, payment_status text NOT NULL,
 event_at timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,context_id,event_id),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
REVOKE ALL ON finance.events FROM PUBLIC;

CREATE FUNCTION finance.connection() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,finance,core AS $$
DECLARE info jsonb; row finance.accounts;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind' NOT IN ('master','partner','organization') OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Finance scope denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO row FROM finance.accounts WHERE tenant_id=current_setting('app.tenant_id')::uuid AND context_id=(info->>'id')::uuid;
 IF row.context_id IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('environment',row.environment,'keyCiphertext',row.key_ciphertext,'keyHint',row.key_hint,'snapshot',row.snapshot,'lastSyncAt',row.last_sync_at,'lastError',row.last_error,'webhookVerified',row.webhook_verified_at IS NOT NULL);
END $$;

CREATE FUNCTION finance.save_connection(p_environment text,p_ciphertext jsonb,p_hint text,p_webhook_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,finance,core AS $$
DECLARE info jsonb;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind' NOT IN ('master','partner','organization') OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Finance scope denied' USING ERRCODE='42501'; END IF;
 IF p_environment NOT IN ('sandbox','production') OR jsonb_typeof(p_ciphertext)<>'object' OR length(p_hint)<>4 OR length(p_webhook_hash)<>64 THEN RAISE EXCEPTION 'Invalid connection' USING ERRCODE='22023'; END IF;
 INSERT INTO finance.accounts(tenant_id,context_id,environment,key_ciphertext,key_hint,webhook_hash)
 VALUES(current_setting('app.tenant_id')::uuid,(info->>'id')::uuid,p_environment,p_ciphertext,p_hint,p_webhook_hash)
 ON CONFLICT(tenant_id,context_id) DO UPDATE SET environment=excluded.environment,key_ciphertext=excluded.key_ciphertext,key_hint=excluded.key_hint,webhook_hash=excluded.webhook_hash,webhook_verified_at=NULL,snapshot='{}'::jsonb,last_sync_at=NULL,last_error=NULL,updated_at=now();
END $$;

CREATE FUNCTION finance.webhook_scope(p_context uuid) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,finance AS $$
 SELECT webhook_hash FROM finance.accounts WHERE context_id=p_context
$$;

CREATE FUNCTION finance.accept_event(p_context uuid,p_event_id text,p_type text,p_payment_id text,p_status text,p_at timestamptz) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,finance AS $$
DECLARE item finance.accounts; inserted integer;
BEGIN
 SELECT * INTO item FROM finance.accounts WHERE context_id=p_context FOR UPDATE;
 IF item.context_id IS NULL THEN RAISE EXCEPTION 'Unknown webhook target' USING ERRCODE='22023'; END IF;
 IF length(p_event_id)>100 OR length(p_type)>100 OR length(p_payment_id)>100 OR length(p_status)>60 OR p_at IS NULL THEN RAISE EXCEPTION 'Invalid event' USING ERRCODE='22023'; END IF;
 INSERT INTO finance.events(tenant_id,context_id,event_id,event_type,provider_id,payment_status,event_at)
 VALUES(item.tenant_id,item.context_id,p_event_id,p_type,p_payment_id,p_status,p_at)
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS inserted=ROW_COUNT;
 IF inserted=1 THEN
  UPDATE finance.charges SET status=p_status,last_event_at=p_at,updated_at=now()
  WHERE tenant_id=item.tenant_id AND context_id=item.context_id AND provider_id=p_payment_id AND (last_event_at IS NULL OR p_at>last_event_at);
  UPDATE finance.accounts SET webhook_verified_at=coalesce(webhook_verified_at,now()) WHERE tenant_id=item.tenant_id AND context_id=item.context_id;
 END IF;
 RETURN inserted=1;
END $$;

CREATE FUNCTION finance.save_snapshot(p_snapshot jsonb,p_error text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,finance,core AS $$
DECLARE info jsonb;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind' NOT IN ('master','partner','organization') OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Finance scope denied' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_snapshot)<>'object' OR length(p_snapshot::text)>300000 THEN RAISE EXCEPTION 'Invalid snapshot' USING ERRCODE='22023'; END IF;
 UPDATE finance.accounts SET snapshot=p_snapshot,last_sync_at=CASE WHEN p_error IS NULL THEN now() ELSE last_sync_at END,last_error=left(p_error,200),updated_at=now()
 WHERE tenant_id=current_setting('app.tenant_id')::uuid AND context_id=(info->>'id')::uuid;
END $$;

CREATE FUNCTION finance.child_summary() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,finance,core AS $$
DECLARE info jsonb; result jsonb;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind' NOT IN ('master','partner') OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Finance scope denied' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('contextId',c.id,'name',c.name,'connected',a.context_id IS NOT NULL,'environment',a.environment,'snapshot',a.snapshot,'lastSyncAt',a.last_sync_at,'lastError',a.last_error) ORDER BY c.name),'[]'::jsonb)
 INTO result FROM core.contexts c LEFT JOIN finance.accounts a ON a.tenant_id=c.tenant_id AND a.context_id=c.id
 WHERE c.tenant_id=current_setting('app.tenant_id')::uuid AND c.parent_id=(info->>'id')::uuid AND c.kind=CASE WHEN info->>'kind'='master' THEN 'partner' ELSE 'organization' END AND c.status='active' AND c.deleted_at IS NULL;
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION finance.connection(),finance.save_connection(text,jsonb,text,text),finance.webhook_scope(uuid),finance.accept_event(uuid,text,text,text,text,timestamptz),finance.save_snapshot(jsonb,text),finance.child_summary() FROM PUBLIC;
GRANT USAGE ON SCHEMA finance TO noduos_app;
GRANT EXECUTE ON FUNCTION finance.connection(),finance.save_connection(text,jsonb,text,text),finance.webhook_scope(uuid),finance.accept_event(uuid,text,text,text,text,timestamptz),finance.save_snapshot(jsonb,text),finance.child_summary() TO noduos_app;
