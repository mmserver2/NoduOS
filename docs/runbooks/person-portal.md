# Portal do morador/cliente — primeira entrega

## Jornada implementada

1. Gestor cadastra a pessoa em Pessoas, mantendo o cadastro operacional existente.
2. Gestor proprietário/administrador seleciona uma pessoa ativa com e-mail e gera um convite.
3. Link secreto compartilhado manualmente, válido por 48 horas, uso único. Reemissão revoga os anteriores.
4. Nova conta define senha; conta existente precisa comprovar sua senha atual. Não há associação automática por CPF/e-mail sem aceite autenticado.
5. Conta recebe `end_user`, sem capacidades administrativas. O portal retorna somente a pessoa vinculada à sessão e seu contexto.
6. Portal mostra cadastro operacional, presença da foto e situação de sincronização dos próprios acessos; Minha Conta mantém edição das credenciais de login separada do cadastro operacional.

O convite NÃO concede acesso físico, não envia fotos e não toca em WireGuard.
O token fica no fragmento do link (não na URL da API), é enviado no corpo da ativação e somente seu hash é persistido. Abrir o link não o consome.

## Migração 023

Cria links contextualizados mantendo `ops.people.user_id` legado. Migra somente memberships `viewer` vinculadas a pessoas para `end_user`; gestores não são reclassificados. Revoga o provisionamento legado de conta viewer. Não altera fotos ou permissões faciais.

Novas tabelas não concedem acesso direto a `noduos_app`; funções restritas verificam ator, contexto e pessoa. API possui lista explícita de rotas permitidas ao usuário final antes dos handlers administrativos.

Antes da publicação: backup atual, migração auditada, testes de banco isolado com ACL equivalente à produção, testes completos, validação de interface e teste de login/ativação pela API. A base de ensaio tinha ACLs ausentes; permissões legadas foram reconstruídas a partir dos GRANT/REVOKE da produção, somente no banco de ensaio.

## Limites desta entrega

- Não concede papel de responsável, unidade, propriedade ou locação. Esse vínculo operacional terá contrato próprio, concedido pelo gestor.
- Ainda não inclui painel de bloqueio/desbloqueio do portal, cancelamento explícito de convite, recuperação de senha, edição de foto pelo usuário, convites de visita, reservas ou pagamentos.
- Mudanças de e-mail no cadastro operacional invalidam convites ainda não consumidos. Conta já vinculada mantém sua identidade.
- Uma conta pode possuir cadastros separados em vários contextos; seletor atual troca contextos do mesmo tenant. Troca entre tenants precisa de evolução própria.
- Revogação de portal não deve ser confundida com revogação física.
- Sem mensagens automáticas ou envio externo de convites nesta implementação.
- Sem novo módulo comercial genérico: adaptador integra o módulo existente `condo.residents`, preservando identificadores.

## Estado

Publicado em 17/10/2026 na release `/opt/noduos/releases/person-portal-20261017/app`.

- 62 testes de runtime, verificações estruturais/tipagem e build passaram no staging; 16 testes relevantes repetidos na release.
- Migração e cenários de isolamento/ativação testados em `noduos_evolution_test_20261016`, com dados sintéticos revertidos.
- Teste HTTP real isolado passou: login do gestor → cadastro → convite → ativação → login pessoal → consulta própria; endpoints administrativos recusados. Fixtures removidas e processo de teste encerrado.
- Backup `noduos-full-20261017T204746Z` criado antes da alteração; `schema-with-acl.sql` complementa o dump legado sem ACL. Nenhum backup removido.
- Inventário de 20 migrações históricas registrado como `baseline_observed`; somente 023 executada, sem reaplicar SQL histórico.
- Não havia contas vinculadas legadas ou memberships viewer em produção antes da migração.
- A release runtime anterior não incluía os arquivos históricos de migração; o verificador recusou a primeira tentativa sem alterar o banco. Inventário canônico foi incluído na nova release antes de aplicar 023.
- Nenhum convite enviado a terceiros e nenhum cadastro de teste criado em produção.
- Interface compilada, mas ainda sem validação visual no navegador com um usuário real.

Retorno de aplicação: manter a migração aditiva e os dados. A release anterior não oferece a nova jornada nem conhece o perfil end_user; não reverter esses usuários para viewer. Em caso de rollback, suspender a ativação do portal até corrigir a versão, preservando os vínculos.
