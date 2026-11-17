\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE noduos_owner;
CREATE OR REPLACE FUNCTION cowork.public_photo(ctx uuid,photo uuid) RETURNS bytea LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,cowork AS $$
DECLARE s cowork.sites;url text;outdata bytea;
BEGIN
 SELECT * INTO s FROM cowork.sites WHERE context_id=ctx;
 IF s.context_id IS NULL OR cowork.public_site(s.slug) IS NULL THEN RETURN NULL;END IF;
 url:='/api/v1/public/cowork-media/'||ctx::text||'/'||photo::text;
 IF NOT COALESCE((s.config->'gallery') ? url,false) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s.config->'types') t WHERE (t->>'active')::boolean AND (t->'photos') ? url) THEN RETURN NULL;END IF;
 SELECT data INTO outdata FROM cowork.photos WHERE id=photo AND context_id=ctx;RETURN outdata;
END $$;
COMMIT;
