# Hotelaria / Flat — estado da entrega em 2026-10-25

Esta pasta é uma cópia da versão live de 2026-10-25 com a implementação nova, não um deploy. Não publicar a árvore antiga `current-release-20261022` sobre o servidor atual.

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

## Impedimento de publicação

O banco de produção registra migrações até a 034. Há migrações pendentes 035–042 de outros módulos antes da nova 043. O runner oficial exige aplicação em ordem e proíbe comandos de controle de transação/role embutidos; a 035 contém `\set`, `BEGIN` e `SET LOCAL ROLE`. A tentativa de aplicar toda a sequência numa cópia isolada do banco falhou e fez rollback; produção não foi alterada.

Não aplicar a 043 manualmente fora de ordem e não registrar migrações como aplicadas sem executá-las. Próximo trabalho: auditar/corrigir a cadeia 035–042, ensaiar a sequência inteira num clone atualizado da produção e só então publicar o módulo em piloto controlado no Urban. Manter o fluxo anterior até essa validação.
