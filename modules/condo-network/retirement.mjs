// Explicit operator action on the router. Never remove an interface, a key,
// a WAN/SIP route, an unowned rule or another customer's recovery job.
export function routerRetirementScript(tunnel,profile){
 if(!/^[0-9a-f-]{36}$/i.test(tunnel.id)||!/^wg-[A-Za-z0-9_.-]{1,28}$/.test(tunnel.interface_name)||!/^10\.66\.0\.(?:[2-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-4])\/32$/.test(tunnel.client_tunnel_address)||!profile||!/^[A-Za-z0-9+/]{43}=$/.test(profile.serverPublicKey))throw new Error('INVALID_TUNNEL');
 const tag='NodeOS-'+tunnel.id;
 return `{
:local peers [/interface/wireguard/peers find where interface="${tunnel.interface_name}"]
:local owned [/interface/wireguard/peers find where interface="${tunnel.interface_name}" and public-key="${profile.serverPublicKey}"]
:if ([:len $peers] > 1) do={ :error "Pare: interface compartilhada; nenhuma alteracao aplicada" }
:if (([:len $peers] = 1) && ([:len $owned] != 1)) do={ :error "Pare: peer diferente; nenhuma alteracao aplicada" }
/system/scheduler disable [find where name="${tag}-timer" and comment="NodeOS managed recovery"]
/system/script/job remove [find where script="${tag}-recovery"]
/system/script remove [find where name="${tag}-recovery" and comment="NodeOS managed recovery"]
/interface/wireguard/peers remove $owned
/ip/address remove [find where interface="${tunnel.interface_name}" and address="${tunnel.client_tunnel_address}"]
:put "NodeOS: conexao antiga encerrada; aplique o cadastro novo. WAN, SIP e chave da interface preservados"
}`;
}
