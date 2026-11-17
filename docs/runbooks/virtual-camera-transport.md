# Transporte virtual para câmeras e equipamentos

## Responsabilidades

NodeOS é a fonte de clientes, contextos, condomínios, túneis, equipamentos,
segredos e permissões. O endereço físico continua em ops.devices.ip_address.
connection_address é calculado a partir do ID autorizado do dispositivo e seu
túnel; não existe cadastro de câmera paralelo para o Frigate.

## Introdução compatível

A migração 034 adiciona routing_mode (legacy por padrão) e virtual_subnet.
Não converte linhas existentes, não muda peers e não aplica scripts em routers.
NETWORK_VIRTUAL_TRANSPORT=1 habilita o modo mapped somente para novos cadastros.
Manter desligado até homologação do RouterOS e do caminho RTSP no piloto.

Cada IP de cliente 10.66.0.2..254 recebe um slot /23 dentro de 10.200.0.0/15;
o prefixo final mantém o tamanho da LAN (/23.. /30). O banco impede sobreposição
de aliases entre todos os clientes, inclusive sob RLS e concorrência. A capacidade
continua limitada ao pool WireGuard existente; esgotamento é erro explícito.

GET /v1/network/tunnels/:id/transport-plan prepara o script de migração sem
modificar banco, rotas, WireGuard ou MikroTik. Retorna applied=false e
requiresRouterValidation=true. Não há conversão automática de instalações legacy.

## Aplicação do piloto — ainda depende de autorização do equipamento

1. Fazer backup da configuração RouterOS e guardar acesso de manutenção.
2. Validar import/dry-run no RouterOS da instalação e a versão efetivamente usada.
3. Aplicar o script por instalação autorizada. Ele não muda a WAN nem as chaves.
4. Homologar netmap, retorno, firewall e recuperação preservada, incluindo duas
   redes físicas iguais. Script gerado não é evidência de instalação.
5. Só então implementar/ativar a conversão legacy e liberar o padrão para novos
   túneis. A integração Frigate deve consumir os IDs e connection_address do
   inventário existente, por identidade de serviço própria e escopo explícito.

O gerador mapped não inclui a interface VPN na lista LAN; permite somente a
origem do hub, bloqueia tráfego não autorizado pelo túnel e traduz o retorno
para o roteador local. Não limpar conntrack global nem alterar regras alheias.

## Verificações e reversão

Testes: alocação /23.. /30, IPs repetidos entre clientes, limites de rede,
negação fora de escopo, conflito/overlap de peers, reversão em falha de rota e
compatibilidade dos scripts legacy e da recuperação v3.1.

A API mantém o limite atual de 253 IPs de clientes. O pool virtual é reservado
ao transporte; a validação de novos cadastros recusa LAN sobreposta a esse pool.
O modo mapped não deve ser considerado homologado somente pelos testes de código.

Rollback desta introdução: voltar a release anterior da API. Como os clientes
atuais permanecem legacy, a migração aditiva pode permanecer no banco. Depois
da ativação de um cliente mapped, rollback requer também o plano de rede daquele
cliente; nunca voltar cegamente o servidor para uma versão que ignore o modo.
