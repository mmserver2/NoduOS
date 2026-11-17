ALTER TABLE finance.accounts
 ADD COLUMN webhook_id text,
 ADD COLUMN webhook_url text;

CREATE OR REPLACE FUNCTION finance.connection() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,finance,core AS $$
DECLARE info jsonb; row finance.accounts;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind' NOT IN ('master','partner','organization') OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Finance scope denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO row FROM finance.accounts WHERE tenant_id=current_setting('app.tenant_id')::uuid AND context_id=(info->>'id')::uuid;
 IF row.context_id IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('environment',row.environment,'keyCiphertext',row.key_ciphertext,'keyHint',row.key_hint,'snapshot',row.snapshot,'lastSyncAt',row.last_sync_at,'lastError',row.last_error,'webhookVerified',row.webhook_verified_at IS NOT NULL,'webhookConfigured',row.webhook_id IS NOT NULL,'webhookId',row.webhook_id,'webhookUrl',row.webhook_url);
END $$;

CREATE FUNCTION finance.save_webhook(p_id text,p_url text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,finance,core AS $$
DECLARE info jsonb;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind' NOT IN ('master','partner','organization') OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Finance scope denied' USING ERRCODE='42501'; END IF;
 IF length(p_id) NOT BETWEEN 1 AND 150 OR p_url !~ '^https://[^[:space:]]+$' THEN RAISE EXCEPTION 'Invalid webhook' USING ERRCODE='22023'; END IF;
 UPDATE finance.accounts SET webhook_id=p_id,webhook_url=p_url,updated_at=now()
 WHERE tenant_id=current_setting('app.tenant_id')::uuid AND context_id=(info->>'id')::uuid;
END $$;

REVOKE ALL ON FUNCTION finance.save_webhook(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION finance.save_webhook(text,text) TO noduos_app;
