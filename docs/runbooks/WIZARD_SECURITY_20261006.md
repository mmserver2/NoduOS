# Wizard — pacote de segurança, 06/10/2026

Base: d9dc34c. Sem migração de banco, varredura, ativação ou alteração de equipamento durante implantação.

## Contratos aplicados em conjunto

- Rotas específicas de condomínio, rede, descoberta e equipamentos verificam os módulos habilitados no tenant/contexto, além das capacidades do usuário. Descoberta/importação exigem rede e dispositivos; a família de condomínio também exige gestão.
- Novas redes e ações de descoberta/ativação/importação aceitam somente RFC1918 canônica /23 a /30, roteador utilizável, sem sobreposição com interfaces IPv4 locais ou pool/endereço WireGuard. Redes legadas fora dessa política continuam consultáveis, mas suas ações são recusadas. Outros tamanhos exigem desenho específico.
- Descoberta verifica que a rota para o roteador usa a interface WireGuard configurada; não segue redirects HTTP e limita a leitura de identificação a 16 KB. Isso não substitui segmentação/firewall ou homologação da descoberta.
- Importação exige Idempotency-Key, vincula comando/contexto/ator e fingerprint HMAC das credenciais, sem persistir senha em idempotência. Usuário e senha são exigidos juntos; espaços são preservados.
- Escritas concorrentes para o mesmo IP/condomínio são serializadas antes da gravação da credencial. Duplicidade explícita retorna 409. O frontend reutiliza a chave na tentativa atual e limpa credenciais após sucesso; alteração do comando depois de uma tentativa efetivada retorna conflito, não troca de chave silenciosa.
- Contratos de rede e importação passam por entradas próprias dos módulos, com autorização/orquestração HTTP na API. Não é extração completa do wizard.

## Testes e operação

Executar check:all e tests/runtime/wizard-postgres.integration.mjs em banco vazio dedicado via NODEOS_WIZARD_TEST_DB. Integração usa somente dados e secret store sintéticos. Smoke publicado consulta perfil/listas, tenta rede inválida e importação sem chave, sem executar descoberta ou ativação.

Backup de banco e Git antes da troca de release, restauração em banco separado com conexões posteriormente desabilitadas. Preservar a release anterior. Sem push automático. Sem novos pacotes.

## Limites importantes

O cofre em arquivos não participa da transação PostgreSQL. Falha após gravar segredo pode deixar arquivo criptografado órfão; não o apagar automaticamente, pois uma falha de confirmação de commit pode ser ambígua. Não há garantia exactly-once de efeito externo.

Ativação WireGuard ainda precisa de reconciliação, reserva global de sub-redes/peers entre tenants, persistência após reboot, auditoria de etapas e recuperação de falha parcial. O alocador atual de endereços, sob RLS, também requer serviço global apropriado; não contornar RLS. Nenhuma ativação é homologada por este pacote.

Segredos e configuração do host exigem plano próprio de backup/restore protegido; os backups automáticos deste pacote cobrem banco e código, não comprovam recuperação integral dos arquivos do cofre. Rotacionar sua chave pode invalidar fingerprints de importações anteriores; conflitos exigem conferência do cadastro, não nova tentativa cega.

Faltam testes E2E em navegador e RLS completo sob papel da aplicação, homologação Hikvision/Intelbras/RTSP, modelos/firmwares e responsáveis operacionais. Não tratar protocolos sugeridos pelo fingerprint como identificação confirmada.
