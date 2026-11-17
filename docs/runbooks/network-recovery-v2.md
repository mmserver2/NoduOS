# Recuperação de rede v2 — implementação e limites

## Estado em 17/10/2026

Código integrado ao gerador de configuração da API, no módulo `condo.network`.
A lista de túneis e a criação de túneis entregam o mesmo padrão versionado.
A tela Rede e MikroTik oferece atualização somente da recuperação, diagnóstico
e comando de desativação. Não precisa recriar o túnel existente.

Publicado na API e interface em 17/10/2026; ainda não homologado nem aplicado no RouterOS.
Os testes de geração não equivalem à execução no equipamento. A versão gerada
nunca é apresentada como versão instalada: `installationStatus=not_verified`.

## O que mudou

### Evidência de publicação

- Release: `/opt/noduos/releases/network-recovery-v2-20261017/app`.
- Release anterior preservada: `/opt/noduos/releases/tunnel-allocation-20261015T2323/app`.
- Staging: 59 testes passaram; compilação da interface concluída.
- Candidate runtime: 13 testes passaram e sintaxe da API validada.
- Após publicação: health OK, página HTTP 200 e endpoint de rede sem sessão HTTP 401.
- Reiniciado somente `noduos-api`; WireGuard permaneceu ativo, com handshake recente.
- Hashes de `wg0.conf` e `restore-wireguard.mjs` iguais antes e depois.
- Não houve aplicação em MikroTik, alteração de banco ou teste de queda de WAN.
- A rota temporária `NodeOS-TESTE-DHCP` precisa ser conferida antes do ensaio de failover.

- Gerador extraído do handler para o módulo de rede, com validação estrita dos
  campos interpolados no RouterOS; nomes de cliente não viram comandos.
- Reaplicar não reinicia a interface WireGuard, não muda a chave privada e não
  altera em massa rotas antigas com comentários iguais.
- Peer já existente recebe o endpoint e keepalive do perfil atual do servidor.
- Rota privada válida é reutilizada; nenhuma rota default de internet é alterada.
- Leitura de chave retorna somente a pública, sem `print detail` da interface.
- Script e scheduler têm identificadores estáveis por túnel e proteção contra
  colisão com scripts não gerenciados pelo NodeOS.
- Após handshake obsoleto e falhas consecutivas, a recuperação limpa somente a
  conexão UDP correspondente ao endpoint, porta remota e porta local do túnel.
  Há intervalo mínimo entre tentativas; bloqueios manuais de interface/peer
  permanecem respeitados. Não dispara abertura de porta ou reenvio de pessoas.
- Scheduler persistente, executado no roteador; não depende do navegador nem
  de o servidor conseguir alcançar um túnel que caiu.

## O que isto NÃO resolve sozinho

O servidor Linux não pode escolher o link de saída de uma MikroTik remota sem
configurar essa MikroTik. A recuperação v2 é independente do nome/quantidade
dos links, mas usa a política de roteamento existente. Não detecta nem corrige
sozinha a ausência de failover quando o provedor perde internet mantendo o link
fisicamente ativo. Não promete funcionar através de bloqueio UDP do provedor.

O perfil de failover WAN gerenciado, com inventário por instalação, prioridades,
testes de saúde e aplicação/reversão rastreáveis, ainda precisa ser implementado.
Não reutilizar como padrão global os arquivos experimentais específicos do Beedo
em `implementation/network-failover`. Não embutir seus IPs ou interfaces no produto.

Não há acesso administrativo estabelecido à MikroTik nesta execução. A aplicação
remota em massa não está autorizada como substituta da homologação; gerar/copiar
um script não confirma que ele foi instalado. Interfaces, roteamento por política,
VRFs e múltiplos peers exigem validação por instalação.

## Validação antes de publicar/ativar

1. Executar os testes de runtime e a compilação da interface no staging.
2. Validar o script gerado no RouterOS 7.20.4 com import verbose e dry-run.
3. Aplicar primeiro somente a recuperação, em equipamento autorizado, mantendo
   acesso local e o comando de desativação disponíveis.
4. Verificar scheduler/run-count, logs, propriedades de peer e ausência de erros.
5. Ensaiar perda e retorno em cada link; comprovar não interferência nos demais
   serviços, chaves, cadastro e acessos. Validar queda com interface ainda ativa.
6. Reiniciar roteador/servidor somente em janela combinada; comprovar reconexão.
7. Só então consolidar a versão instalada e avançar a ativação por cliente.

Limitação já existente preservada: regras legadas de firewall/LAN do provisionamento
inicial precisam de revisão de política própria; este patch não modifica regras
existentes nem reordena silenciosamente o firewall do cliente.
