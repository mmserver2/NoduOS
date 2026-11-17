-- Additive onboarding. Existing people/photos/device registrations are untouched.
ALTER TABLE ops.people ADD COLUMN person_kind text CHECK(person_kind IN ('resident','visitor','provider'));
ALTER TABLE ops.people ADD COLUMN unit_id uuid;
ALTER TABLE ops.people ADD COLUMN valid_from timestamptz;
ALTER TABLE ops.people ADD COLUMN valid_until timestamptz;
ALTER TABLE ops.people ADD CONSTRAINT person_unit_scope FOREIGN KEY(tenant_id,context_id,unit_id) REFERENCES community.locations(tenant_id,context_id,id);
ALTER TABLE ops.people ADD CONSTRAINT person_profile_window CHECK(person_kind IS NULL OR
 (person_kind='resident' AND unit_id IS NOT NULL AND valid_from IS NULL AND valid_until IS NULL) OR
 (person_kind IN ('visitor','provider') AND valid_from IS NOT NULL AND valid_until IS NOT NULL AND valid_until>valid_from));
ALTER TABLE community.assignments ADD COLUMN source text NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','people'));
ALTER TABLE core.users ADD COLUMN password_change_suggested boolean NOT NULL DEFAULT false;

CREATE FUNCTION core.person_access_current(p_user uuid,p_tenant uuid,p_context uuid) RETURNS boolean
 LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog,ops AS $$
 SELECT EXISTS(SELECT 1 FROM ops.person_account_links l JOIN ops.people p ON p.id=l.person_id AND p.tenant_id=l.tenant_id AND p.context_id=l.context_id
 WHERE l.user_id=p_user AND l.tenant_id=p_tenant AND l.context_id=p_context AND p.status='active'
 AND (p.valid_from IS NULL OR p.valid_from<=now()) AND (p.valid_until IS NULL OR p.valid_until>now()))
$$;

ALTER FUNCTION core.current_context_info() RENAME TO current_context_info_before_people;
CREATE FUNCTION core.current_context_info() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,core AS $$
DECLARE info jsonb;
BEGIN
 info:=core.current_context_info_before_people();
 IF info->>'role'='end_user' AND NOT core.person_access_current(current_setting('app.user_id')::uuid,(info->>'tenantId')::uuid,(info->>'id')::uuid) THEN
 RAISE EXCEPTION 'Person outside validity or no active link' USING ERRCODE='42501'; END IF;
 RETURN info||jsonb_build_object('passwordChangeSuggested',coalesce((SELECT password_change_suggested FROM core.users WHERE id::text=current_setting('app.user_id')),false));
END $$;

ALTER FUNCTION core.get_login_contexts(uuid) RENAME TO get_login_contexts_before_people;
CREATE FUNCTION core.get_login_contexts(p_user_id uuid) RETURNS TABLE(tenant_id uuid,tenant_name text,context_id uuid,context_name text,role text)
 LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog,core AS $$
 SELECT c.* FROM core.get_login_contexts_before_people(p_user_id) c
 WHERE c.role<>'end_user' OR core.person_access_current(p_user_id,c.tenant_id,c.context_id)
$$;
ALTER FUNCTION core.get_session(text,text) RENAME TO get_session_before_people;
CREATE FUNCTION core.get_session(p_token_hash text,p_kind text) RETURNS TABLE(session_id uuid,user_id uuid,email text,user_name text,tenant_id uuid,tenant_name text,context_id uuid,context_name text,role text)
 LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog,core AS $$
 SELECT s.* FROM core.get_session_before_people(p_token_hash,p_kind) s
 WHERE s.role<>'end_user' OR core.person_access_current(s.user_id,s.tenant_id,s.context_id)
$$;

CREATE FUNCTION core.save_person_profile(p_id uuid,p_input jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops,community AS $$
DECLARE info jsonb; p ops.people; role_id uuid; role_name text; start_at timestamptz; end_at timestamptz; unit uuid; selected uuid[];
BEGIN
 info:=core.current_context_info();
 IF info->>'kind'<>'organization' OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(current_setting('app.context_id'),740162));
 SELECT * INTO p FROM ops.people WHERE id=p_id AND tenant_id::text=current_setting('app.tenant_id') AND context_id::text=current_setting('app.context_id') FOR UPDATE;
 IF p.id IS NULL THEN RAISE EXCEPTION 'Person unavailable' USING ERRCODE='22023'; END IF;
 IF p_input->>'kind' IS NULL OR p_input->>'kind' NOT IN ('resident','visitor','provider') THEN RAISE EXCEPTION 'Invalid kind' USING ERRCODE='22023'; END IF;
 SELECT array_agg(value::uuid) INTO selected FROM jsonb_array_elements_text(p_input->'spaceIds');
 IF coalesce(cardinality(selected),0) NOT BETWEEN 1 AND 100 OR (SELECT count(DISTINCT id) FROM unnest(selected) id)<>cardinality(selected) THEN RAISE EXCEPTION 'Spaces required' USING ERRCODE='22023'; END IF;
 -- The cowork catalog and access structure share physical room identifiers.
 INSERT INTO ops.spaces(id,tenant_id,context_id,name,status)
 SELECT id,tenant_id,context_id,name,'active' FROM cowork.rooms WHERE id=ANY(selected) AND tenant_id=p.tenant_id AND context_id=p.context_id AND status='active'
 ON CONFLICT(id) DO NOTHING;
 INSERT INTO community.locations(id,tenant_id,context_id,kind)
 SELECT r.id,r.tenant_id,r.context_id,'room' FROM cowork.rooms r JOIN ops.spaces s ON s.id=r.id AND s.tenant_id=r.tenant_id AND s.context_id=r.context_id
 WHERE r.id=ANY(selected) AND r.tenant_id=p.tenant_id AND r.context_id=p.context_id AND r.status='active' ON CONFLICT(id) DO NOTHING;
 -- Attach the existing physical inventory, preserving IDs; never invent doors.
 PERFORM community.attach_existing_spaces();
 IF (SELECT count(*) FROM ops.spaces s JOIN community.locations l ON l.id=s.id AND l.tenant_id=s.tenant_id AND l.context_id=s.context_id WHERE s.id=ANY(selected) AND s.tenant_id=p.tenant_id AND s.context_id=p.context_id AND s.status='active' AND NOT EXISTS(SELECT 1 FROM cowork.rooms r WHERE r.id=s.id AND r.tenant_id=s.tenant_id AND r.context_id=s.context_id AND r.status<>'active'))<>cardinality(selected) THEN
 RAISE EXCEPTION 'Space outside context or inactive' USING ERRCODE='22023'; END IF;
 unit:=nullif(p_input->>'unitId','')::uuid;start_at:=(p_input->>'validFrom')::timestamptz;end_at:=(p_input->>'validUntil')::timestamptz;
 IF unit IS NOT NULL AND NOT EXISTS(SELECT 1 FROM community.locations l JOIN ops.spaces s ON s.id=l.id WHERE l.id=unit AND l.tenant_id=p.tenant_id AND l.context_id=p.context_id AND l.kind IN ('unit','room') AND s.status='active') THEN RAISE EXCEPTION 'Unit required' USING ERRCODE='22023'; END IF;
 UPDATE ops.people SET person_kind=p_input->>'kind',unit_id=unit,valid_from=start_at,valid_until=end_at WHERE id=p.id;
 role_name:=CASE p_input->>'kind' WHEN 'resident' THEN 'Morador' WHEN 'visitor' THEN 'Visitante' ELSE 'Prestador' END;
 INSERT INTO community.roles(id,tenant_id,context_id,name) VALUES(gen_random_uuid(),p.tenant_id,p.context_id,role_name) ON CONFLICT(context_id,name) DO NOTHING;
 SELECT id INTO role_id FROM community.roles WHERE tenant_id=p.tenant_id AND context_id=p.context_id AND name=role_name AND status='active';
 IF role_id IS NULL THEN RAISE EXCEPTION 'Role inactive' USING ERRCODE='22023'; END IF;
 -- Only this form's grants are replaced. Manually managed policy stays intact.
 UPDATE community.assignments SET status='inactive' WHERE person_id=p.id AND tenant_id=p.tenant_id AND context_id=p.context_id AND source='people' AND status='active';
 INSERT INTO community.assignments(id,tenant_id,context_id,person_id,role_id,location_id,can_invite,valid_from,valid_until,source)
 SELECT gen_random_uuid(),p.tenant_id,p.context_id,p.id,role_id,id,false,coalesce(start_at,date_trunc('milliseconds',now())),end_at,'people' FROM unnest(selected) id;
END $$;

CREATE FUNCTION core.person_profile_summary(p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,core,ops,community AS $$
DECLARE info jsonb; p ops.people;
BEGIN
 info:=core.current_context_info();
 SELECT * INTO p FROM ops.people WHERE id=p_id AND tenant_id::text=current_setting('app.tenant_id') AND context_id::text=current_setting('app.context_id');
 IF p.id IS NULL OR (info->>'role' NOT IN ('owner','admin','operator','viewer') AND NOT EXISTS(SELECT 1 FROM ops.person_account_links WHERE person_id=p.id AND user_id::text=current_setting('app.user_id'))) THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('kind',p.person_kind,'unitId',p.unit_id,'validFrom',p.valid_from,'validUntil',p.valid_until,
 'unitName',(SELECT name FROM ops.spaces WHERE id=p.unit_id AND tenant_id=p.tenant_id AND context_id=p.context_id),
 'spaces',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name) ORDER BY s.name) FROM community.assignments a JOIN ops.spaces s ON s.id=a.location_id AND s.tenant_id=a.tenant_id AND s.context_id=a.context_id WHERE a.person_id=p.id AND a.tenant_id=p.tenant_id AND a.context_id=p.context_id AND a.source='people' AND a.status='active'),'[]'::jsonb),
 'portal',coalesce((SELECT jsonb_build_object('linked',true,'email',u.email) FROM ops.person_account_links l JOIN core.users u ON u.id=l.user_id WHERE l.person_id=p.id AND l.tenant_id=p.tenant_id AND l.context_id=p.context_id),'{"linked":false}'::jsonb));
END $$;

CREATE FUNCTION core.remove_person_profile_links(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops,community AS $$
DECLARE info jsonb; p ops.people;
BEGIN
 info:=core.current_context_info();
 SELECT * INTO p FROM ops.people WHERE id=p_id AND tenant_id::text=current_setting('app.tenant_id') AND context_id::text=current_setting('app.context_id') FOR UPDATE;
 IF p.id IS NULL THEN RAISE EXCEPTION 'Person unavailable' USING ERRCODE='22023'; END IF;
 IF p.person_kind IS NOT NULL AND (info->>'kind'<>'organization' OR info->>'role' NOT IN ('owner','admin')) THEN RAISE EXCEPTION 'Only manager removes assigned access' USING ERRCODE='42501'; END IF;
 IF info->>'role' NOT IN ('owner','admin','operator') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 DELETE FROM community.assignments WHERE person_id=p.id AND tenant_id=p.tenant_id AND context_id=p.context_id AND source='people';
END $$;
REVOKE ALL ON FUNCTION core.remove_person_profile_links(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.remove_person_profile_links(uuid) TO noduos_app;

CREATE FUNCTION core.ensure_person_portal(p_id uuid,p_salt text,p_hash text,p_params jsonb,p_correlation uuid) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
DECLARE info jsonb; p ops.people; u core.users; created boolean:=false; linked uuid;
BEGIN
 info:=core.current_context_info();
 IF info->>'kind'<>'organization' OR info->>'role' NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM ops.people WHERE id=p_id AND tenant_id::text=current_setting('app.tenant_id') AND context_id::text=current_setting('app.context_id') FOR UPDATE;
 IF p.id IS NULL OR p.status<>'active' OR p.email IS NULL THEN RAISE EXCEPTION 'Email required' USING ERRCODE='22023'; END IF;
 SELECT user_id INTO linked FROM ops.person_account_links WHERE person_id=p.id;
 IF linked IS NOT NULL THEN RETURN jsonb_build_object('created',false,'linked',true,'email',(SELECT email FROM core.users WHERE id=linked)); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(lower(p.email),23));
 SELECT * INTO u FROM core.users WHERE email=lower(p.email) FOR UPDATE;
 IF u.id IS NULL THEN
  IF length(p_salt)<>32 OR length(p_hash)<>128 OR jsonb_typeof(p_params)<>'object' THEN RAISE EXCEPTION 'Credential invalid' USING ERRCODE='22023'; END IF;
  INSERT INTO core.users(id,email,name,password_salt,password_hash,password_params,initial_password_required,password_change_suggested)
  VALUES(gen_random_uuid(),lower(p.email),p.name,p_salt,p_hash,p_params,false,true) RETURNING * INTO u;created:=true;
 ELSE
  IF u.status<>'active' THEN RAISE EXCEPTION 'Account inactive' USING ERRCODE='22023'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM core.memberships WHERE user_id=u.id AND context_id=p.context_id AND (role<>'end_user' OR status<>'active')) OR EXISTS(SELECT 1 FROM ops.person_account_links WHERE user_id=u.id AND context_id=p.context_id AND person_id<>p.id) THEN RAISE EXCEPTION 'Account already linked in context' USING ERRCODE='23505'; END IF;
 INSERT INTO core.memberships(id,user_id,tenant_id,context_id,role) VALUES(gen_random_uuid(),u.id,p.tenant_id,p.context_id,'end_user') ON CONFLICT(user_id,context_id) DO NOTHING;
 INSERT INTO ops.person_account_links(person_id,tenant_id,context_id,user_id) VALUES(p.id,p.tenant_id,p.context_id,u.id);
 UPDATE ops.portal_invitations SET revoked_at=now() WHERE person_id=p.id AND consumed_at IS NULL AND revoked_at IS NULL;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES(p.tenant_id,p.context_id,current_setting('app.user_id')::uuid,'person.portal.provisioned','Person',p.id::text,p_correlation,jsonb_build_object('accountCreated',created));
 RETURN jsonb_build_object('created',created,'linked',true,'email',u.email);
END $$;

CREATE FUNCTION core.person_first_access(p_session uuid,p_salt text,p_hash text,p_params jsonb,p_correlation uuid) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
DECLARE info jsonb; actor uuid:=current_setting('app.user_id')::uuid; pending boolean;
BEGIN
 info:=core.current_context_info();
 IF info->>'role'<>'end_user' OR NOT (info->>'passwordChangeSuggested')::boolean OR NOT EXISTS(SELECT 1 FROM core.user_sessions WHERE id=p_session AND user_id=actor AND revoked_at IS NULL AND access_expires_at>now()) THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 SELECT password_change_suggested INTO pending FROM core.users WHERE id=actor FOR UPDATE;
 IF pending IS DISTINCT FROM true THEN RAISE EXCEPTION 'First access already completed' USING ERRCODE='42501'; END IF;
 IF p_hash IS NOT NULL THEN
  IF p_salt IS NULL OR length(p_salt)<>32 OR length(p_hash)<>128 OR p_params IS NULL OR jsonb_typeof(p_params)<>'object' THEN RAISE EXCEPTION 'Credential invalid' USING ERRCODE='22023'; END IF;
  UPDATE core.users SET password_salt=p_salt,password_hash=p_hash,password_params=p_params WHERE id=actor;
  UPDATE core.user_sessions SET revoked_at=now() WHERE user_id=actor AND id<>p_session AND revoked_at IS NULL;
 END IF;
 UPDATE core.users SET password_change_suggested=false WHERE id=actor;
 INSERT INTO core.audit_log(tenant_id,context_id,user_id,action,resource_type,resource_id,correlation_id,metadata)
 VALUES((info->>'tenantId')::uuid,(info->>'id')::uuid,actor,'person.first_access.completed','User',actor::text,p_correlation,jsonb_build_object('passwordChanged',p_hash IS NOT NULL));
END $$;

ALTER FUNCTION core.portal_self() RENAME TO portal_self_before_people;
CREATE FUNCTION core.portal_self() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path=pg_catalog,core,ops AS $$
DECLARE result jsonb; pid uuid;
BEGIN
 result:=core.portal_self_before_people();pid:=(result->'person'->>'id')::uuid;
 RETURN result||jsonb_build_object('profile',core.person_profile_summary(pid));
END $$;
REVOKE ALL ON FUNCTION core.current_context_info_before_people(),core.get_login_contexts_before_people(uuid),core.get_session_before_people(text,text),core.portal_self_before_people(),core.person_access_current(uuid,uuid,uuid),core.save_person_profile(uuid,jsonb),core.person_profile_summary(uuid),core.ensure_person_portal(uuid,text,text,jsonb,uuid),core.person_first_access(uuid,text,text,jsonb,uuid),core.current_context_info(),core.get_login_contexts(uuid),core.get_session(text,text),core.portal_self() FROM PUBLIC,noduos_app;
GRANT EXECUTE ON FUNCTION core.save_person_profile(uuid,jsonb),core.person_profile_summary(uuid),core.ensure_person_portal(uuid,text,text,jsonb,uuid),core.person_first_access(uuid,text,text,jsonb,uuid),core.current_context_info(),core.get_login_contexts(uuid),core.get_session(text,text),core.portal_self() TO noduos_app;
