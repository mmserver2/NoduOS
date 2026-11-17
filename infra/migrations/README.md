# Migrações do runtime

Os arquivos 001–022 são históricos (006 e 008 não existem neste inventário).
Não devem ser repetidos contra um banco existente: alguns contêm comandos do
psql, transações próprias ou operações que não são idempotentes.

O executor `scripts/migrate-runtime.mjs` oferece:

- `status`: consulta somente leitura do histórico e arquivos pendentes.
- `baseline noduos-full-YYYYMMDDTHHMMSSZ`: registra os hashes dos 20 arquivos
  históricos, sem executar seu SQL. Exige revisão prévia do banco, backup
  completo e ensaio de restauração. O identificador fornecido é uma evidência
  operacional; o programa não verifica a existência ou integridade do backup.
- `apply`: executa apenas arquivos posteriores a 022 e registra seus hashes
  na mesma transação. Recusa histórico alterado, arquivos ausentes e numeração
  inserida retroativamente. Execuções concorrentes usam trava no banco.

Executar com identidade administrativa do PostgreSQL, nunca pela API pública.
No servidor Linux, por exemplo, para o banco isolado de testes:

```sh
sudo -u postgres env PGDATABASE=noduos_evolution_test_20261016 node scripts/migrate-runtime.mjs status
```

Sem `PGDATABASE`, o destino é `noduos`. Confirme o destino antes de executar
`baseline` ou `apply`. O papel `noduos_owner` precisa poder criar o esquema
`deployment` no banco de destino. O papel da aplicação não acessa o histórico.

Novos arquivos devem usar SQL simples, sem comandos psql, controle da transação
ou troca de papel: essas responsabilidades pertencem ao executor. As migrações
novas devem ser aditivas e testadas em uma restauração isolada antes da publicação.
Não alterar hashes já registrados. Uma correção deve ser outro arquivo.

`baseline_observed` significa inventário observado e revisado, não comprovação
de execução histórica de cada arquivo. A primeira instalação de um banco vazio
ainda exige o procedimento histórico de bootstrap; este executor não o substitui.
