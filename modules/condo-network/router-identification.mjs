import {ipv4Number,networkRange,validateRemoteNetwork} from './runtime.mjs';
const invalid=message=>{throw Object.assign(new Error(message),{status:400,code:'ROUTER_IDENTIFICATION_INVALID'});};
const dotted=n=>[24,16,8,0].map(s=>(n>>>s)&255).join('.');
// Validate the subnet before an RB address exists, without persisting a guessed IP.
export function validatePendingNetwork(subnet,routerIp,protectedCidrs=[]){
 const range=networkRange(subnet);if(!range)invalid('Informe a rede interna no formato CIDR.');
 return validateRemoteNetwork(subnet,routerIp||dotted(range.first+1),protectedCidrs);
}
export function parseInstallationReport(tunnel,input){
 let publicKey=input.publicKey,routerIp=tunnel.router_ip;
 if(input.installationReport){
  if(typeof input.installationReport!=='string'||input.installationReport.length>240)invalid('Cole a linha NODEOS completa exibida pela RB.');
  const parts=input.installationReport.trim().split('|');
  if(parts.length!==4||parts[0]!=='NODEOS'||parts[1]!==tunnel.id)invalid('O resultado pertence a outra instalação ou está incompleto. Execute o script deste cadastro.');
  routerIp=parts[2];publicKey=parts[3];
 }
 if(!routerIp)invalid('Execute o comando na RB e cole a linha NODEOS com o IP identificado e a chave pública.');
 validateRemoteNetwork(tunnel.remote_subnet,routerIp);
 // RouterOS terminals may wrap the public key onto a second line. Accept only
 // whitespace as formatting; the key itself still has strict base64 validation.
 if(typeof publicKey==='string')publicKey=publicKey.replace(/[\t\r\n ]/g,'');
 if(typeof publicKey!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(publicKey))invalid('Chave pública WireGuard inválida.');
 return {routerIp,publicKey};
}
export function lanAddressDetection(tunnel){
 const range=networkRange(tunnel.remote_subnet),router=ipv4Number(tunnel.router_ip);
 if(!range||range.address!==range.first||range.prefix<23||range.prefix>30||tunnel.router_ip&&(router===null||router<=range.first||router>=range.last))invalid('Confira a rede e o endereço da RB.');
 if(tunnel.router_ip&&!tunnel.router_ip_auto)return `:local nodeosLanAddresses [/ip/address find where address~"^${tunnel.router_ip.replaceAll('.','[.]')}/" and disabled=no]
:if ([:len $nodeosLanAddresses] != 1) do={ :error "NodeOS: IP informado nao pertence de forma unica a esta RB; confira IP > Addresses." }
:local nodeosLanIp "${tunnel.router_ip}"`;
 // Prefer the address carrying this exact connected network. This avoids selecting
 // an auxiliary /32 (Urban's .252/32) instead of the bridge's DHCP .47/24.
 return `:local nodeosLanIp ""
:local nodeosLanCount 0
:foreach addr in=[/ip/address find where disabled=no and network=${tunnel.remote_subnet.split('/')[0]}] do={
 :local address [/ip/address get $addr address]
 :local slash [:find $address "/"]
 :if ([:pick $address ($slash + 1) [:len $address]] = "${range.prefix}") do={
  :set nodeosLanIp [:pick $address 0 $slash]
  :set nodeosLanCount ($nodeosLanCount + 1)
 }
}
:if ($nodeosLanCount != 1) do={ :error "NodeOS: nenhuma ou varias interfaces correspondem a rede informada. Selecione o IP da RB manualmente no wizard." }`;
}
export function installationReportCommand(tunnel){
 if(!/^[0-9a-f-]{36}$/i.test(tunnel.id)||!/^wg-[A-Za-z0-9_.-]{1,28}$/.test(tunnel.interface_name))invalid('Instalação inválida.');
 return `{\n${lanAddressDetection(tunnel)}\n:put ("NODEOS|${tunnel.id}|" . $nodeosLanIp . "|" . [/interface/wireguard get [find where name="${tunnel.interface_name}"] public-key])\n}`;
}
