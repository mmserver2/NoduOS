-- Staged privileges only. Apply with the community schema in an isolated
-- migration test before making either available to the production API.
-- All listed tables use forced row-level security for tenant and context.
GRANT USAGE ON SCHEMA community TO noduos_app;
GRANT SELECT, INSERT, UPDATE ON community.locations TO noduos_app;
GRANT SELECT, INSERT ON community.roles, community.assignments,
  community.access_points, community.policies TO noduos_app;
GRANT SELECT, INSERT, UPDATE ON community.reservations, community.visits TO noduos_app;
GRANT SELECT ON community.access_authorizations TO noduos_app;
GRANT EXECUTE ON FUNCTION community.attach_existing_spaces() TO noduos_app;
GRANT EXECUTE ON FUNCTION core.register_visit_invitation(text,uuid),
  core.visit_invitation_scope(text), core.visit_invitation_enabled(text),
  core.remove_visit_invitation(text,uuid) TO noduos_app;
-- No access-task or hardware-command privilege is granted here. Expiration,
-- revocation and reconciliation require a separately reviewed worker role.
