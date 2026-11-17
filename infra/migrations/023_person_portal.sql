-- Additive portal foundation. No equipment operations or photo migration.
ALTER TABLE core.memberships DROP CONSTRAINT memberships_role_check;
ALTER TABLE core.memberships ADD CONSTRAINT memberships_role_check CHECK(role IN ('owner','admin','operator','viewer','end_user'));
CREATE TABLE ops.person_account_links (
 person_id uuid PRIMARY KEY REFERENCES ops.people(id) ON DELETE CASCADE,
 tenant_id uuid NOT NULL, context_id uuid NOT NULL, user_id uuid NOT NULL REFERENCES core.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,context_id), FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
-- Preserve the old linkage, but stop treating a person account as an admin viewer.
ALTER TABLE ops.people NO FORCE ROW LEVEL SECURITY;
INSERT INTO ops.person_account_links(person_id,tenant_id,context_id,user_id)
 SELECT id,tenant_id,context_id,user_id FROM ops.people WHERE user_id IS NOT NULL;
ALTER TABLE core.memberships NO FORCE ROW LEVEL SECURITY;
UPDATE core.memberships m SET role='end_user' FROM ops.person_account_links l
 WHERE m.user_id=l.user_id AND m.context_id=l.context_id AND m.role='viewer';
ALTER TABLE core.memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE ops.people FORCE ROW LEVEL SECURITY;
CREATE TABLE ops.portal_invitations (
 id uuid PRIMARY KEY, person_id uuid NOT NULL REFERENCES ops.people(id) ON DELETE CASCADE,
 tenant_id uuid NOT NULL, context_id uuid NOT NULL, email text NOT NULL,
 token_hash text NOT NULL UNIQUE CHECK(length(token_hash)=64),
 expires_at timestamptz NOT NULL DEFAULT(now()+interval '48 hours'),
 consumed_at timestamptz, revoked_at timestamptz,
 created_by uuid NOT NULL REFERENCES core.users(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,context_id) REFERENCES core.contexts(tenant_id,id)
);
REVOKE ALL ON ops.person_account_links,ops.portal_invitations FROM PUBLIC,noduos_app;

CREATE FUNCTION core.issue_portal_invitation(p_person uuid,p_hash text,p_correlation uuid) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; p ops.people; invitation_id uuid:=gen_random_uuid(); actor uuid:=current_setting('app.user_id')::uuid;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind'<>'organization' OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM ops.people WHERE id=p_person AND tenant_id::text=current_setting('app.tenant_id') AND context_id::text=current_setting('app.context_id') FOR UPDATE;
 IF p.id IS NULL OR p.status<>'active' OR p.email IS NULL OR p.email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Active person with email required' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM ops.person_account_links WHERE person_id=p.id) THEN RAISE EXCEPTION 'Already linked' USING ERRCODE='23505'; END IF;
 UPDATE ops.portal_invitations SET revoked_at=now() WHERE person_id=p.id AND consumed_at IS NULL AND revoked_at IS NULL;
 INSERT INTO ops.portal_invitations(id,person_id,tenant_id,context_id,email,token_hash,created_by)
 VALUES(invitation_id,p.id,p.tenant_id,p.context_id,lower(p.email),p_hash,actor);
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id)
 VALUES(p.tenant_id,p.context_id,actor,'portal.invitation.issued','Person',p.id,p_correlation);
 RETURN jsonb_build_object('id',invitation_id,'expiresAt',now()+interval '48 hours');
END $$;

-- Returns only the invited email to the trusted API, never to an anonymous browser.
CREATE FUNCTION core.portal_invitation_email(p_hash text) RETURNS text LANGUAGE sql SECURITY DEFINER
 SET search_path=pg_catalog,ops AS $$
 SELECT email FROM ops.portal_invitations WHERE token_hash=p_hash AND expires_at>now() AND consumed_at IS NULL AND revoked_at IS NULL
$$;

CREATE FUNCTION core.accept_portal_invitation(p_hash text,p_expected_user uuid,p_expected_password text,p_salt text,p_password text,p_params jsonb,p_correlation uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE inv ops.portal_invitations; p ops.people; u core.users; ctx core.contexts; role_name text;
BEGIN
 SELECT * INTO inv FROM ops.portal_invitations WHERE token_hash=p_hash FOR UPDATE;
 IF inv.id IS NULL OR inv.expires_at<=now() OR inv.consumed_at IS NOT NULL OR inv.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='22023'; END IF;
 PERFORM set_config('app.tenant_id',inv.tenant_id::text,true); PERFORM set_config('app.context_id',inv.context_id::text,true);
 SELECT * INTO p FROM ops.people WHERE id=inv.person_id FOR UPDATE;
 SELECT * INTO ctx FROM core.contexts WHERE id=inv.context_id AND status='active';
 IF p.id IS NULL OR p.status<>'active' OR lower(p.email) IS DISTINCT FROM inv.email OR ctx.id IS NULL OR
 NOT EXISTS(SELECT 1 FROM core.tenants WHERE id=inv.tenant_id AND status='active') OR
 NOT EXISTS(SELECT 1 FROM core.memberships WHERE user_id=inv.created_by AND context_id=inv.context_id AND role IN ('owner','admin') AND status='active')
 THEN RAISE EXCEPTION 'Invitation no longer authorized' USING ERRCODE='42501'; END IF;
 -- Serialize concurrent acceptance of the same account email across spaces.
 PERFORM pg_advisory_xact_lock(hashtextextended(inv.email,23));
 SELECT * INTO u FROM core.users WHERE email=inv.email FOR UPDATE;
 IF u.id IS NOT NULL THEN
   IF u.status<>'active' OR p_expected_user IS DISTINCT FROM u.id OR p_expected_password IS DISTINCT FROM u.password_hash THEN RAISE EXCEPTION 'Account verification required' USING ERRCODE='42501'; END IF;
 ELSE
   IF p_expected_user IS NOT NULL OR p_salt IS NULL OR p_password IS NULL OR p_params IS NULL THEN RAISE EXCEPTION 'Account changed' USING ERRCODE='42501'; END IF;
   INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params,initial_password_required)
   VALUES(gen_random_uuid(),inv.email,p.name,p_salt,p_password,p_params,false) RETURNING * INTO u;
 END IF;
 PERFORM set_config('app.user_id',u.id::text,true);
 SELECT role INTO role_name FROM core.memberships WHERE user_id=u.id AND context_id=inv.context_id;
 IF role_name IS NOT NULL AND (role_name<>'end_user' OR NOT EXISTS(SELECT 1 FROM core.memberships WHERE user_id=u.id AND context_id=inv.context_id AND status='active')) THEN RAISE EXCEPTION 'Membership conflict' USING ERRCODE='42501'; END IF;
 INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES(gen_random_uuid(),u.id,inv.tenant_id,inv.context_id,'end_user') ON CONFLICT(user_id,context_id) DO NOTHING;
 PERFORM core.current_context_info(); -- Also checks suspended ancestors.
 INSERT INTO ops.person_account_links(person_id,tenant_id,context_id,user_id) VALUES(p.id,inv.tenant_id,inv.context_id,u.id);
 UPDATE ops.portal_invitations SET consumed_at=now() WHERE id=inv.id;
 UPDATE ops.portal_invitations SET revoked_at=now() WHERE person_id=p.id AND id<>inv.id AND consumed_at IS NULL AND revoked_at IS NULL;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id)
 VALUES(inv.tenant_id,inv.context_id,u.id,'portal.invitation.accepted','Person',p.id,p_correlation);
 RETURN jsonb_build_object('activated',true);
END $$;

CREATE FUNCTION core.portal_self() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; p ops.people;
BEGIN
 info:=core.current_context_info();
 IF info->>'role'<>'end_user' THEN RAISE EXCEPTION 'Portal only' USING ERRCODE='42501'; END IF;
 SELECT people.* INTO p FROM ops.people people JOIN ops.person_account_links l ON l.person_id=people.id
 WHERE l.user_id::text=current_setting('app.user_id') AND l.context_id::text=current_setting('app.context_id') AND l.tenant_id::text=current_setting('app.tenant_id') AND people.status='active';
 IF p.id IS NULL THEN RAISE EXCEPTION 'No active person link' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('person',jsonb_build_object('id',p.id,'name',p.name,'email',p.email,'contact',p.contact,'hasPhoto',p.photo_ref IS NOT NULL),
 'context',info,'brand',core.effective_brand(),
 'access',coalesce((SELECT jsonb_agg(jsonb_build_object('name',d.name,'status',a.sync_status,'enabled',a.desired_enabled)) FROM ops.person_device_access a JOIN ops.devices d ON d.id=a.device_id AND d.tenant_id=a.tenant_id AND d.context_id=a.context_id WHERE a.person_id=p.id AND a.tenant_id=p.tenant_id AND a.context_id=p.context_id),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION core.issue_portal_invitation(uuid,text,uuid),core.portal_invitation_email(text),core.accept_portal_invitation(text,uuid,text,text,text,jsonb,uuid),core.portal_self() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.issue_portal_invitation(uuid,text,uuid),core.portal_invitation_email(text),core.accept_portal_invitation(text,uuid,text,text,text,jsonb,uuid),core.portal_self() TO noduos_app;
-- Legacy endpoint must not create more viewer accounts. Kept in the DB for rollback only.
REVOKE EXECUTE ON FUNCTION core.provision_person_account(uuid,text,text,text,text,jsonb,uuid) FROM noduos_app;
