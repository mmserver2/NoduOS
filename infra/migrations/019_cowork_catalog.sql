\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE noduos_owner;
SET LOCAL lock_timeout='5s';
CREATE SCHEMA IF NOT EXISTS cowork AUTHORIZATION noduos_owner;
CREATE TABLE cowork.sites(
 context_id uuid PRIMARY KEY, tenant_id uuid NOT NULL,
 slug text NOT NULL UNIQUE CHECK(slug ~ '^[a-z0-9][a-z0-9-]{2,63}$'),
 published boolean NOT NULL DEFAULT false,
 config jsonb NOT NULL DEFAULT '{"types":[]}',
 version integer NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE TABLE cowork.requests(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, context_id uuid NOT NULL,
 idempotency_key uuid NOT NULL, fingerprint text NOT NULL,
 type_id uuid NOT NULL, type_name text NOT NULL, mode text NOT NULL CHECK(mode IN ('hour','half','full','month')),
 desired_date date NOT NULL, desired_time text NOT NULL, hours integer NOT NULL CHECK(hours BETWEEN 1 AND 12),
 total_cents integer NOT NULL CHECK(total_cents>=0), site_version integer NOT NULL,
 name text NOT NULL, email text NOT NULL, phone text NOT NULL, note text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'received' CHECK(status IN ('received','contacted','cancelled')),
 payment_status text NOT NULL DEFAULT 'not_created' CHECK(payment_status='not_created'),
 access_status text NOT NULL DEFAULT 'not_granted' CHECK(access_status='not_granted'),
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(context_id,idempotency_key),FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
CREATE INDEX cowork_requests_scope ON cowork.requests(tenant_id,context_id,created_at DESC);
ALTER TABLE cowork.sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE cowork.requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY scope ON cowork.sites USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
CREATE POLICY scope ON cowork.requests USING(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true)) WITH CHECK(tenant_id::text=current_setting('app.tenant_id',true) AND context_id::text=current_setting('app.context_id',true));
GRANT USAGE ON SCHEMA cowork TO noduos_app;
GRANT SELECT,INSERT,UPDATE ON cowork.sites,cowork.requests TO noduos_app;

-- Public lookup exposes only a published cowork, with active ancestry and entitlement.
-- This function never borrows a manager identity or returns manager/contact credentials.
CREATE FUNCTION cowork.public_site(p_slug text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,cowork,core,ops AS $$
DECLARE s cowork.sites;c core.contexts;rootrow core.contexts;n text;p text;sc text;tc text;logo text;depth integer:=0;
BEGIN
 SELECT * INTO s FROM cowork.sites WHERE slug=p_slug AND published;
 IF s.context_id IS NULL THEN RETURN NULL;END IF;
 SELECT * INTO c FROM core.contexts WHERE id=s.context_id AND tenant_id=s.tenant_id AND kind='organization' AND organization_type='coworking';
 IF c.id IS NULL OR NOT EXISTS(SELECT 1 FROM core.tenants WHERE id=s.tenant_id AND status='active') THEN RETURN NULL;END IF;
 n:=c.name;
 LOOP
  IF c.id IS NULL OR c.status<>'active' OR depth>2 OR NOT EXISTS(SELECT 1 FROM core.module_entitlements WHERE tenant_id=c.tenant_id AND context_id=c.id AND module_id='condo.reservations' AND enabled) THEN RETURN NULL;END IF;
  p:=coalesce(p,c.brand_color);sc:=coalesce(sc,c.brand_secondary_color);tc:=coalesce(tc,c.brand_tertiary_color);logo:=coalesce(logo,c.brand_logo_url);
  IF c.id=s.context_id THEN n:=coalesce(c.brand_name,c.name);END IF;
  IF c.parent_id IS NULL THEN rootrow:=c;EXIT;END IF;
  SELECT * INTO c FROM core.contexts WHERE id=c.parent_id AND tenant_id=s.tenant_id;
  depth:=depth+1;
 END LOOP;
 IF p IS NULL THEN SELECT primary_color INTO p FROM ops.settings WHERE tenant_id=s.tenant_id AND context_id=rootrow.id;END IF;
 RETURN jsonb_build_object('tenantId',s.tenant_id,'contextId',s.context_id,'slug',s.slug,'version',s.version,'config',s.config,
 'brand',jsonb_build_object('organization_name',n,'primary_color',coalesce(p,'#00A37A'),'secondary_color',coalesce(sc,'#2563EB'),'tertiary_color',coalesce(tc,'#172B3A'),'logo_url',logo));
END $$;
REVOKE ALL ON FUNCTION cowork.public_site(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cowork.public_site(text) TO noduos_app;
COMMIT;
