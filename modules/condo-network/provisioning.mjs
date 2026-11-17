import {lanAddressDetection,installationReportCommand} from './router-identification.mjs';
import {ipv4Number,networkRange} from './runtime.mjs';
import {transportSubnet,transportAddress} from './transport.mjs';

// v3.4 fails safely if a temporary or legacy route would compete with the
// dedicated NodeOS route. Equal-cost routes would otherwise create ECMP and
// make only a subset of LAN devices appear reachable through the tunnel.
export const NETWORK_CONFIGURATION_VERSION='routeros-recovery-v3.4-route-guard-v1';
function invalid() {throw Object.assign(new Error('Dados inválidos para gerar a configuração de rede'),{status:400,code:'NETWORK_CONFIGURATION_INVALID'});}
function inputs(tunnel,profile) {
  const id=tunnel.id,iface=tunnel.interface_name;
  const server=networkRange(profile.serverAddress),client=networkRange(tunnel.client_tunnel_address),remote=networkRange(tunnel.remote_subnet),pool=networkRange(profile.clientPool);
  if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||
     typeof iface!=='string'||!/^wg-[A-Za-z0-9_.-]{1,28}$/.test(iface)||!server||!client||client.prefix!==32||!remote||!pool||
     typeof profile.serverPublicKey!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(profile.serverPublicKey)||
     typeof profile.endpointHost!=='string'||profile.endpointHost.length>253||
     !(ipv4Number(profile.endpointHost)!==null||/^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(profile.endpointHost))||
     !Number.isInteger(profile.endpointPort)||profile.endpointPort<1||profile.endpointPort>65535)invalid();
  return {id,iface,serverHost:profile.serverAddress.split('/')[0],clientHost:tunnel.client_tunnel_address.split('/')[0],
    tag:`NodeOS-${id}`,watch:`NodeOS-${id}-recovery`,timer:`NodeOS-${id}-timer`,counter:`nodeosFail${id.replaceAll('-','')}`};
}

// RouterOS chooses the WAN using its own routing policy. Never invent WAN names,
// gateways or health-check routes on a customer's router.
export function recoveryScript(tunnel,profile) {
  const {iface,watch,timer,counter,serverHost,clientHost}=inputs(tunnel,profile);
  const last=`${counter}LastRecovery`,wan=`${counter}Wan`,pending=`${counter}WanChanged`,attempts=`${counter}Attempts`;
  const state=`${counter}State`,pingType=`${counter}PingType`,handshakeType=`${counter}HandshakeType`;
  return `:local nodeosWatch [/system/script find where name="${watch}"]
:if ([:len $nodeosWatch] > 1) do={ :error "NodeOS: ambiguous recovery script" }
:if ([:len $nodeosWatch] = 1) do={ :if ([/system/script get $nodeosWatch comment] != "NodeOS managed recovery") do={ :error "NodeOS: script name collision" } }
:local nodeosTimer [/system/scheduler find where name="${timer}"]
:if ([:len $nodeosTimer] > 1) do={ :error "NodeOS: ambiguous recovery timer" }
:if ([:len $nodeosTimer] = 1) do={ :if ([/system/scheduler get $nodeosTimer comment] != "NodeOS managed recovery") do={ :error "NodeOS: timer name collision" } }
:local saved [/system/script find where name="${watch}-before-v3.3"]
:if ([:len $saved] > 1) do={ :error "NodeOS: ambiguous recovery backup" }
:if ([:len $saved] = 1) do={ :if ([/system/script get $saved comment] != "NodeOS recovery backup v3.3") do={ :error "NodeOS: backup name collision" } }
:if (([:len $saved] = 0) && ([:len $nodeosWatch] = 1)) do={ /system/script add name="${watch}-before-v3.3" comment="NodeOS recovery backup v3.3" policy=read,write,policy,test source=[/system/script get $nodeosWatch source] }
:if ([:len $nodeosTimer] = 1) do={ /system/scheduler set $nodeosTimer disabled=yes }
/system/script/job remove [find where script="${watch}"]
:if ([:len $nodeosWatch] = 0) do={ /system/script add name="${watch}" comment="NodeOS managed recovery" policy=read,write,policy,test source={} }
/system/script set [find where name="${watch}"] policy=read,write,policy,test source={
    :global ${counter}
    :global ${last}
    :global ${wan}
    :global ${pending}
    :global ${attempts}
    :global ${state}
    :global ${pingType}
    :global ${handshakeType}
    :if ([:typeof $${counter}] != "num") do={ :set ${counter} 0 }
    :if ([:typeof $${last}] != "time") do={ :set ${last} 0s }
    :if ([:typeof $${wan}] != "str") do={ :set ${wan} "" }
    :if ([:typeof $${pending}] != "bool") do={ :set ${pending} false }
    :if ([:typeof $${attempts}] != "num") do={ :set ${attempts} 0 }
    :if ([:typeof $${state}] != "str") do={ :set ${state} "initializing" }
    :if ([:len [/system/script/job find where script="${watch}"]] > 1) do={ :error "NodeOS recovery: already running" }
    :local wg [/interface/wireguard find where name="${iface}"]
    :if ([:len $wg] != 1) do={ :error "NodeOS recovery: interface missing or ambiguous" }
    :local peer [/interface/wireguard/peers find where interface="${iface}" and public-key="${profile.serverPublicKey}"]
    :if ([:len $peer] != 1) do={ :error "NodeOS recovery: peer missing or ambiguous" }
    :if ([/interface/wireguard/peers get $peer disabled]) do={ :set ${counter} 0; :return 0 }
    :if ([/interface/wireguard get $wg disabled]) do={ :set ${counter} 0; :return 0 }
    :local activeRoutes [/ip/route find where dst-address="0.0.0.0/0" and routing-table="main" and active=yes]
    :if ([:len $activeRoutes] = 0) do={ :if ($${state} != "no-default-route") do={ :log warning "NodeOS recovery v3.3 ${iface}: no active main default route; waiting" }; :set ${state} "no-default-route"; :set ${counter} 0; :return 0 }
    :local currentWan ""
    :foreach r in=$activeRoutes do={ :set currentWan ($currentWan . [:tostr [/ip/route get $r gateway]] . "|") }
    :if (($${wan} != "") && ($${wan} != $currentWan)) do={ :set ${pending} true }
    :set ${wan} $currentWan
    :local replies [/ping ${serverHost} count=2 interval=500ms src-address=${clientHost}]
    :set ${pingType} [:typeof $replies]
    :local pingHealthy false
    :if ([:typeof $replies] = "num") do={ :if ($replies > 0) do={ :set pingHealthy true } }
    :local handshake [/interface/wireguard/peers get $peer last-handshake]
    :set ${handshakeType} [:typeof $handshake]
    :local handshakeHealthy false
    :local handshakeText [:tostr $handshake]
    :if ([:len $handshakeText] > 0) do={
        :local age [:totime $handshakeText]
        :if ([:typeof $age] = "time") do={ :if (($age > 0s) && ($age < 3m)) do={ :set handshakeHealthy true } }
    }
    :if (($pingHealthy = true) || (($${pending} = false) && ($handshakeHealthy = true))) do={
        :if ($${state} != "healthy") do={ :log info ("NodeOS recovery v3.3 ${iface}: healthy; ping-type=" . $${pingType} . "; handshake-type=" . $${handshakeType}) }
        :set ${state} "healthy"; :set ${counter} 0; :set ${pending} false; :set ${attempts} 0; :return 0
    }
    :if ($${state} != "unreachable") do={ :log warning ("NodeOS recovery v3.3 ${iface}: unreachable; ping-type=" . $${pingType} . "; handshake-type=" . $${handshakeType}) }
    :set ${state} "unreachable"
    :if ($${counter} < 3) do={ :set ${counter} ($${counter} + 1) }
    :if ($${counter} < 3) do={ :return 0 }
    :local now [/system/resource get uptime]
    :local backoff 2m
    :if ($${attempts} >= 3) do={ :set backoff 15m }
    :if (($${last} > 0s) && (($now - $${last}) < $backoff)) do={ :return 0 }
    :if ([:len [/interface/wireguard/peers find where interface="${iface}"]] != 1) do={ :error "NodeOS recovery: dedicated single-peer interface required" }
    :local localPort [/interface/wireguard get $wg listen-port]
    :local nextPort ($localPort + 1)
    :if (($nextPort < 49152) || ($nextPort > 65535)) do={ :set nextPort 49152 }
    :local tries 0
    :while (([:len [/interface/wireguard find where listen-port=$nextPort]] > 0) && ($tries < 128)) do={
        :set nextPort ($nextPort + 1)
        :if ($nextPort > 65535) do={ :set nextPort 49152 }
        :set tries ($tries + 1)
    }
    :if ($tries >= 128) do={ :error "NodeOS recovery: no free local WireGuard port" }
    :set ${last} $now
    :if ($${attempts} < 3) do={ :set ${attempts} ($${attempts} + 1) }
    /interface/wireguard set $wg listen-port=$nextPort
    :set ${counter} 0
    :set ${pending} false
    :log warning ("NodeOS recovery v3.3 ${iface}: UDP session renewed " . $localPort . " -> " . $nextPort . "; keys and WAN routing preserved")
    :return 0
}
:if ([:len $nodeosTimer] = 0) do={ /system/scheduler add name="${timer}" comment="NodeOS managed recovery" disabled=yes interval=20s start-time=startup policy=read,write,policy,test }
/system/scheduler set [find where name="${timer}"] interval=20s start-time=startup policy=read,write,policy,test on-event="/system script run ${watch}" disabled=no`;
}

export function publicKeyCommand(tunnel) { return installationReportCommand(tunnel); }

// WinBox or remote desktop clipboard may discard newlines when pasting.
// Explicit command terminators keep the installation block parseable in either case.
function pasteSafeRouterScript(source){
 return source.split('\n').map(line=>line.trim()).filter(line=>line&&!line.startsWith('#')).map(line=>line.endsWith('{')?line:`${line};`).join('\n');
}

export function configurationArtifacts(tunnel,profile) {
  const data=inputs(tunnel,profile);
  return {
    version:tunnel.routing_mode==='mapped'?`${NETWORK_CONFIGURATION_VERSION}-virtual-v1`:NETWORK_CONFIGURATION_VERSION,
    installationStatus:'not_verified',
    routingPolicy:'existing_router_policy',
    wanFailoverStatus:'requires_per_link_validation',
    recoveryPolicy:'verified_failure_new_udp_socket',
    requiresDedicatedInterface:true,
    networkMode:tunnel.routing_mode||'legacy',
    transportSubnet:transportSubnet(tunnel),
    translatedRouterAddress:tunnel.router_ip?transportAddress(tunnel,tunnel.router_ip):null,
    recoveryScript:`{\n${recoveryScript(tunnel,profile)}\n}`,
    rollbackCommand:`/system/scheduler disable [find where name="${data.timer}" and comment="NodeOS managed recovery"]`,
    diagnosticsCommand:`/interface/wireguard print proplist=name,listen-port,disabled where name="${data.iface}"\n/interface/wireguard/peers print proplist=interface,endpoint-address,endpoint-port,current-endpoint-address,last-handshake,rx,tx,persistent-keepalive where interface="${data.iface}"\n/system/scheduler print proplist=name,disabled,interval,run-count where name="${data.timer}"\n/system/script print proplist=name,run-count,last-started where name="${data.watch}"\n/log print where topics~"script" and message~"NodeOS"`,
  };
}

export function mikrotikScript(tunnel,profile) {
  if(tunnel.routing_mode==='mapped')return mappedMikrotikScript(tunnel,profile);
  const {iface,serverHost,clientHost,tag}=inputs(tunnel,profile);
  const rules=[
    [`${tag}-input-server`,`chain=input action=accept in-interface=${iface} src-address=${serverHost}/32`],
    [`${tag}-forward-server`,`chain=forward action=accept in-interface=${iface} src-address=${serverHost}/32 dst-address=${tunnel.remote_subnet} connection-state=new,established,related`],
  ].map(([name,fields])=>managedRule('ip/firewall/filter',name,fields)).join('\n');
  return pasteSafeRouterScript(`# NodeOS ${NETWORK_CONFIGURATION_VERSION}; managed tunnel, no WAN changes
{
${lanAddressDetection(tunnel)}
:if ([:len [/interface/wireguard find where name="${iface}"]] = 0) do={ /interface/wireguard add name="${iface}" listen-port=51820 mtu=1420 comment="${tag}" }
:if ([:len [/ip/address find where address="${tunnel.client_tunnel_address}" and interface="${iface}"]] = 0) do={ /ip/address add address=${tunnel.client_tunnel_address} interface="${iface}" comment="${tag}" }
:local nodeosPeer [/interface/wireguard/peers find where interface="${iface}" and public-key="${profile.serverPublicKey}"]
:if ([:len $nodeosPeer] > 1) do={ :error "NodeOS: ambiguous server peer" }
:if ([:len $nodeosPeer] = 0) do={ /interface/wireguard/peers add interface="${iface}" public-key="${profile.serverPublicKey}" endpoint-address="${profile.endpointHost}" endpoint-port=${profile.endpointPort} allowed-address=${serverHost}/32 persistent-keepalive=25s comment="${tag}" } else={ /interface/wireguard/peers set $nodeosPeer endpoint-address="${profile.endpointHost}" endpoint-port=${profile.endpointPort} persistent-keepalive=25s }
# Reuse a valid route. Never rewrite every legacy route sharing a comment.
${serverRoute(iface,serverHost,tag)}
${rules}
# A linha NODEOS contem somente o IP local e a chave publica.
:put ("NODEOS|${tunnel.id}|" . $nodeosLanIp . "|" . [/interface/wireguard get [find where name="${iface}"] public-key])
}`);
}

// Add only rules owned by this tunnel. A changed/ambiguous managed rule is a
// conflict, not permission to overwrite an operator's configuration.
function managedRule(table,tag,fields){
 return `:local owned [/${table} find where comment="${tag}"]
:if ([:len $owned] > 1) do={ :error "NodeOS: ambiguous managed rule" }
:if ([:len $owned] = 1) do={ :if ([:len [/${table} find where comment="${tag}" and ${fields.replaceAll(' ',' and ')}]] != 1) do={ :error "NodeOS: managed rule changed; review required" } }
:if ([:len $owned] = 0) do={ :if ([:len [/${table} find]] > 0) do={ /${table} add ${fields} comment="${tag}" place-before=0 } else={ /${table} add ${fields} comment="${tag}" } }`;
}

// RouterOS versions can fail a combined find on an interface gateway even
// when print shows the route. Read its properties explicitly before adding.
function serverRoute(iface,serverHost,tag){
 const competing=`:foreach r in=[/ip/route find where dst-address=${serverHost}/32] do={ :if (([:tostr [/ip/route get $r routing-table]] = "main") && ([/ip/route get $r disabled] = false) && ([:tostr [/ip/route get $r gateway]] != "${iface}")) do={ :error "NodeOS: rota concorrente para o servidor; remova a rota temporaria antes de continuar" } }`;
 const lookup=`:foreach r in=[/ip/route find where dst-address=${serverHost}/32] do={ :if (([:tostr [/ip/route get $r routing-table]] = "main") && ([:tostr [/ip/route get $r gateway]] = "${iface}") && ([/ip/route get $r disabled] = false)) do={ :set nodeosRouteOk true } }`;
 return `:local nodeosRouteOk false\n${competing}\n${lookup}\n:if ($nodeosRouteOk = false) do={ :if ([:len [/ip/route find where comment="${tag}-server"]] > 0) do={ :error "NodeOS: rota existente requer revisao" }; /ip/route add dst-address=${serverHost}/32 gateway="${iface}" comment="${tag}-server" }\n${lookup}\n:if ($nodeosRouteOk = false) do={ :error "NodeOS: rota privada do servidor nao foi criada" }`;
}

export function mappedMikrotikScript(tunnel,profile){
 const {iface,serverHost,tag,clientHost}=inputs(tunnel,profile);
 const virtual=transportSubnet(tunnel);
 if(tunnel.routing_mode!=='mapped')invalid();
 if(tunnel.router_ip)transportAddress(tunnel,tunnel.router_ip);
 const nat=managedRule('ip/firewall/nat',`${tag}-map`,
  `chain=dstnat action=netmap in-interface=${iface} src-address=${serverHost}/32 dst-address=${virtual} to-addresses=${tunnel.remote_subnet}`);
 const snat=managedRule('ip/firewall/nat',`${tag}-return`,
  tunnel.router_ip_auto||!tunnel.router_ip?`chain=srcnat action=masquerade in-interface=${iface} src-address=${serverHost}/32 dst-address=${tunnel.remote_subnet}`:`chain=srcnat action=src-nat in-interface=${iface} src-address=${serverHost}/32 dst-address=${tunnel.remote_subnet} to-addresses=${tunnel.router_ip}`);
 // Insertion order is reversed because each rule is inserted before existing
 // rules. Unsolicited customer traffic cannot enter another customer's LAN.
 const rules=[
  [`${tag}-input-deny`,`chain=input action=drop in-interface=${iface}`],
  [`${tag}-input-server`,`chain=input action=accept in-interface=${iface} src-address=${serverHost}/32`],
  [`${tag}-forward-deny`,`chain=forward action=drop in-interface=${iface}`],
  [`${tag}-forward-return`,`chain=forward action=accept out-interface=${iface} src-address=${tunnel.remote_subnet} dst-address=${serverHost}/32 connection-state=established,related`],
  [`${tag}-forward-server`,`chain=forward action=accept in-interface=${iface} src-address=${serverHost}/32 dst-address=${tunnel.remote_subnet} connection-state=new,established,related`],
 ].map(([name,fields])=>managedRule('ip/firewall/filter',name,fields)).join('\n');
 return pasteSafeRouterScript(`# NodeOS virtual transport v1; apply only after RouterOS validation
{
${lanAddressDetection(tunnel)}
:if ([:len [/interface/wireguard find where name="${iface}"]] = 0) do={ /interface/wireguard add name="${iface}" listen-port=51820 mtu=1420 comment="${tag}" }
:if ([:len [/ip/address find where address="${tunnel.client_tunnel_address}" and interface="${iface}"]] = 0) do={ /ip/address add address=${tunnel.client_tunnel_address} interface="${iface}" comment="${tag}" }
:local nodeosPeer [/interface/wireguard/peers find where interface="${iface}" and public-key="${profile.serverPublicKey}"]
:if ([:len $nodeosPeer] > 1) do={ :error "NodeOS: ambiguous server peer" }
:if ([:len $nodeosPeer] = 0) do={ /interface/wireguard/peers add interface="${iface}" public-key="${profile.serverPublicKey}" endpoint-address="${profile.endpointHost}" endpoint-port=${profile.endpointPort} allowed-address=${serverHost}/32 persistent-keepalive=25s comment="${tag}" }
${serverRoute(iface,serverHost,tag)}
${snat}
${nat}
${rules}
:put ("NODEOS|${tunnel.id}|" . $nodeosLanIp . "|" . [/interface/wireguard get [find where name="${iface}"] public-key])
}`);
}
