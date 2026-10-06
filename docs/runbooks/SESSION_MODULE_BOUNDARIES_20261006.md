# Incremento: sessões e limites dos recursos — 2026-10-06

Base: 4c5ab1a. Sem migração de banco ou alteração de rede/equipamentos.

- Core oferece entrada pública de rotação de sessão, com consumo atômico do hash anterior e escopo de usuário, tenant e contexto.
- Interface compartilha a renovação em andamento, renova antes da expiração e aguarda a rotação antes do logout.
- API deriva módulos e recursos dos manifests existentes. Mantém aliases das rotas atuais, mas rejeita recursos pertencentes a outros módulos.
- Registros genéricos não podem sobrepor metadados do servidor; campos reservados/sensíveis não são devolvidos por esse caminho.

Validação exigida: check:all, testes PostgreSQL em banco vazio exclusivo, smoke HTTP de renovação concorrente, recurso inválido, login/logout e saúde HTTPS. Smoke não cadastra entidades nem atua em hardware; cria/revoga sessão e seus eventos de auditoria.

Implantação: backup de banco e Git, release independente, troca atômica de current e retorno à release anterior em falha de saúde/smoke. Não excluir backups ou releases anteriores. Nenhum push automático.

Limitações: módulos comerciais ainda usam armazenamento genérico em parte; isso não entrega regras de negócio completas nem contratos de todos os módulos. Coordenação da renovação é por instância da página, não entre abas. Testes PostgreSQL reduzidos provam concorrência, não substituem testes completos de RLS. Hardware, RTSP e controle de acesso permanecem sem homologação deste incremento. Sem visual QA automatizado do navegador.
