\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE noduos_owner;
CREATE TABLE cowork.photos(id uuid PRIMARY KEY,tenant_id uuid NOT NULL,context_id uuid NOT NULL,data bytea NOT NULL CHECK(octet_length(data) BETWEEN 100 AND 700000),created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id));
ALTER TABLE cowork.photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY scope ON cowork.photos USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT SELECT,INSERT,DELETE ON cowork.photos TO noduos_app;
CREATE FUNCTION cowork.public_photo(ctx uuid,photo uuid) RETURNS bytea LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,cowork AS $$
DECLARE s cowork.sites;url text;outdata bytea;
BEGIN
 SELECT * INTO s FROM cowork.sites WHERE context_id=ctx;
 IF s.context_id IS NULL OR cowork.public_site(s.slug) IS NULL THEN RETURN NULL;END IF;
 url:='/api/v1/public/cowork-media/'||ctx::text||'/'||photo::text;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s.config->'types') t WHERE (t->>'active')::boolean AND (t->'photos') ? url) THEN RETURN NULL;END IF;
 SELECT data INTO outdata FROM cowork.photos WHERE id=photo AND context_id=ctx;RETURN outdata;
END $$;
REVOKE ALL ON FUNCTION cowork.public_photo(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cowork.public_photo(uuid,uuid) TO noduos_app;
COMMIT;
