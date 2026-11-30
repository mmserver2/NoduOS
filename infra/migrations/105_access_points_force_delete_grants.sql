-- O "apagar passagem com vinculos" (DELETE /v1/community/access-points/:id com
-- {force:true}) remove antes o historico/permissao vinculados e so depois a
-- passagem. O papel de runtime (noduos_app) nao tinha DELETE em nenhuma dessas
-- tabelas; sem isso a chamada falha com 42501 (insufficient_privilege).
-- Liberado explicitamente pelo dono do sistema (nao e um grant automatico):
-- manager_open_attempts/remote_open_attempts sao historico de tentativas de
-- abertura, e policies/access_authorizations sao regras de permissao.
GRANT DELETE ON community.access_authorizations TO noduos_app;
GRANT DELETE ON community.location_access_points TO noduos_app;
GRANT DELETE ON community.manager_open_attempts TO noduos_app;
GRANT DELETE ON community.remote_open_attempts TO noduos_app;
GRANT DELETE ON community.policies TO noduos_app;
