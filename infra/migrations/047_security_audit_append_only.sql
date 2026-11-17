-- Audit events are evidence. Application traffic may append records, never
-- rewrite or remove an event already recorded for a tenant or context.
REVOKE UPDATE, DELETE, TRUNCATE ON core.audit_log FROM noduos_app;

CREATE OR REPLACE FUNCTION core.prevent_audit_log_mutation() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,core
AS $$
BEGIN
 RAISE EXCEPTION 'Audit events are append-only' USING ERRCODE='55000';
END
$$;

REVOKE ALL ON FUNCTION core.prevent_audit_log_mutation() FROM PUBLIC;

DROP TRIGGER IF EXISTS core_audit_log_append_only ON core.audit_log;
CREATE TRIGGER core_audit_log_append_only
 BEFORE UPDATE OR DELETE ON core.audit_log
 FOR EACH ROW EXECUTE FUNCTION core.prevent_audit_log_mutation();
ALTER TABLE core.audit_log ENABLE ALWAYS TRIGGER core_audit_log_append_only;
