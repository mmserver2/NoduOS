# Hotelaria / Flat — publicação em 2026-10-25

Esta pasta contém a implementação publicada em `/opt/noduos/releases/flat-live-20261025-01/app`. O link `/opt/noduos/current` aponta para ela. A versão anterior permanece em `/opt/noduos/releases/manager-live-20261025-01/app` para retorno rápido da aplicação, se necessário.

## Entregue no código

- Painéis separados para gestor, administradora, recepção e equipe; hóspede sem portal.
- Vínculo temporal de administradora por unidade, convites com ativação e escopo por papel/unidade.
- Hospedagens manuais, ocupantes, bloqueio de sobreposição, calendário de sete dias, check-in/check-out e trilha de eventos.
- Limpeza, manutenção, prontidão da unidade e conciliação financeira sem cobrança.
- Interface responsiva com estados e orientações; FNRH Digital indicada apenas como processo externo, sem integração anunciada.

## Validação feita

- `npm run typecheck` e `npm run build:web`: passaram.
- Teste isolado de SQL/RLS: isolamento entre administradoras, equipe limitada a tarefas atribuídas, recepção sem valores financeiros e conflito de estadia: passou.
- Teste isolado de API: convite/ativação, reservas concorrentes, portaria, limpeza, conciliação, troca de administradora e manutenção: passou.
- Revisão visual em navegador do gestor/hospedagens no ambiente isolado: realizada; contraste do destaque e navegação responsiva corrigidos.
- Suíte geral anterior: 40 testes passaram e 2 falharam em `network-provisioning` e `structure-ownership`, fora deste módulo; investigar separadamente antes de declarar regressão zero.

## Publicação e estado do Urban

O banco já continha os efeitos das migrações 035–042, aplicados fora do runner anterior. O script `scripts/reconcile-observed-035-042.mjs` confirmou estruturas, funções, restrições, políticas e privilégios antes de registrar essas etapas como `baseline_observed`. A 043 foi então aplicada pelo runner oficial. O estado final do histórico é `recorded: 38`, `pending: []`.

Backup anterior à publicação: `/opt/noduos/shared/backups/noduos-pre-flat-20261025.dump` (cópia persistente, hash conferido). O ensaio fiel em `noduos_flat_migration_rehearsal3_20261025` passou por reconciliação, migração oficial, teste SQL/RLS e jornada completa de API. Após a troca, `noduos-api.service` iniciou e `/api/health` retornou `ok`; o HTML público em `https://nodeos.com.br/` referencia os ativos desta versão. As 68 unidades Urban foram preservadas. Havia 0 administradoras e 0 hospedagens reais no momento da verificação, portanto convites e check-in reais dependem do primeiro cadastro pelo gestor.

As validações com equipamento, recepcionista e administradora reais ainda dependem do piloto operacional; nenhuma credencial de hóspede ou cobrança automática foi ativada.
