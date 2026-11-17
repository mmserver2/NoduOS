\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE noduos_owner;
INSERT INTO cowork.sites(tenant_id,context_id,slug,published,config)
SELECT tenant_id,id,'beedo',true,jsonb_build_object(
 'headline','Escolha a sala. Encontre seu ritmo.',
 'description','Classic, Lounge ou Hub. Compare os valores e solicite o período ideal para sua próxima visita.',
 'contact','','address','','periodRules','Meio turno, turno completo e mensal: duração e condições serão informadas pelo gestor. Copa e recepção são áreas compartilhadas. A solicitação não bloqueia horários.',
 'privacyNotice','Nome, e-mail e telefone serão usados pelo gestor do Beedo para analisar sua solicitação e entrar em contato. Não envie documentos ou informações sensíveis nas observações. Não há pagamento ou cadastro facial nesta etapa.',
 'acceptRequests',true,'timezone','America/Sao_Paulo',
 'types',jsonb_build_array(
  jsonb_build_object('id',gen_random_uuid(),'name','Classic','description','','capacity',null,'active',true,'photos','[]'::jsonb,'prices',jsonb_build_object('hour',7000,'half',11200,'full',17500,'month',153400)),
  jsonb_build_object('id',gen_random_uuid(),'name','Lounge','description','','capacity',null,'active',true,'photos','[]'::jsonb,'prices',jsonb_build_object('hour',5400,'half',8600,'full',13400,'month',117300)),
  jsonb_build_object('id',gen_random_uuid(),'name','Hub','description','','capacity',null,'active',true,'photos','[]'::jsonb,'prices',jsonb_build_object('hour',10100,'half',16300,'full',25600,'month',225400))))
FROM core.contexts WHERE id='cbaa5f5a-7563-4219-aee2-7170652cdd75' AND organization_type='coworking' AND status='active'
ON CONFLICT(context_id) DO NOTHING;
COMMIT;
