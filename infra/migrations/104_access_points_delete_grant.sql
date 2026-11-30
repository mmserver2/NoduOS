-- O papel de runtime (noduos_app) tinha apenas INSERT/SELECT na tabela inteira,
-- mais UPDATE restrito a colunas específicas (device_id, status, camera_device_id,
-- door_number, opening_enabled, mip_device_address). Nunca teve DELETE: a passagem
-- só podia ser criada ou configurada, nunca apagada pela API.
-- Agora existe um endpoint DELETE /v1/community/access-points/:id (painel: botão
-- "Apagar passagem"), bloqueado por FK RESTRICT se houver histórico/permissão
-- vinculados. Sem este grant, a chamada falha com 42501 (insufficient_privilege).
GRANT DELETE ON community.access_points TO noduos_app;
