# Fortalecimento incremental da idempotência — 06/10/2026

Base: commit 252aa312183b008bd61557c78a3c60b54e9585e6. Aplicação NodeOS já em execução; preservar marca, módulos, banco e rede existentes.

## Escopo

Correção da idempotência das quatro famílias que já utilizavam o gate transacional: cadastros básicos (espaços/pessoas/dispositivos), registros de módulos, condomínios e criação de túnel. A mesma chave só pode repetir resposta quando ator, tenant, contexto, operação e entrada validada coincidem. Entrada normalizada é resumida por SHA-256; não é armazenada como cópia de payload no novo campo.

Autorização permanece obrigatória antes de cada chamada, inclusive replay. Esta alteração não homologa acesso físico, mídia, idempotência de efeitos externos, todas as rotas de escrita nem isolamento dos módulos comerciais. A importação de dispositivo pelo wizard e a ativação de peer ainda exigem revisão própria; não passam por este helper.

## Banco e compatibilidade

Migration 005 acrescenta coluna nullable com formato validado; não remove/regrava registros. Chaves históricas sem fingerprint passam a retornar conflito, pois o pedido original não pode ser comprovado. O operador deve conferir se o cadastro já foi criado antes de emitir nova chave: não repetir automaticamente para contornar esse conflito.

O código anterior tolera a coluna adicional, permitindo rollback da aplicação sem apagar coluna ou dados. O rollback restaura também o comportamento anterior menos protegido; só deve ser usado para recuperar disponibilidade diante de regressão, com investigação imediata.

## Verificação e publicação

1. Confirmar HEAD e árvore limpa; preservar snapshot do código e backup do banco com hash.
2. Testar candidato, sem mexer no processo em produção: gate completo e testes de PostgreSQL em banco exclusivo e vazio `noduos_verify_idempotency_YYYYMMDD`.
3. Aplicar migration com `ON_ERROR_STOP`, transação e limite de espera por lock. Falha bloqueia publicação.
4. Preparar release separada a partir do código validado, preservando dependências e frontend correspondente.
5. Guardar alvo anterior de `current`; trocar symlink atomicamente; reiniciar API e validar health e autenticação. Em falha, restaurar symlink anterior e reiniciar API. Não alterar Nginx, firewall, WireGuard ou equipamentos neste bloco.
6. Registrar release, commit, backup, testes e limitações no relatório de aplicação.

Testes unitários: `node --test tests/runtime/idempotency.test.mjs`.

Integração PostgreSQL: criar banco vazio exclusivo como usuário postgres; executar `NODEOS_IDEMPOTENCY_TEST_DB=<nome> node --test tests/runtime/idempotency-postgres.integration.mjs` sob a mesma identidade local. O teste não usa DATABASE_URL e recusa nomes fora do padrão ou schema core preexistente. A tabela reduzida testa transação/conflito e não substitui ensaio de RLS/autorização da aplicação completa.

Pendências posteriores: reconciliar 18 manifests `condo.*` e CRUD genérico no servidor atual com os donos/contratos do guia de 91 ações, sem remover funcionalidade; ampliar testes HTTP e por domínio; confirmar hardware/modelos/firmwares e condições de teste antes de liberar acionamentos físicos.
