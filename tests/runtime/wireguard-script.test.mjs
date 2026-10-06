import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const file=process.env.NODEOS_SCRIPT_SOURCE || new URL("../../apps/api/src/server.mjs",import.meta.url);
const source=readFileSync(file,"utf8");
const start=source.indexOf("function mikrotikScript(");const end=source.indexOf("function publicKeyCommand(",start);
assert.ok(start>=0&&end>start);
const generate=vm.runInNewContext(`(${source.slice(start,end).trim()})`,{}, {timeout:1000});
const tunnel={name:"Synthetic tunnel",interface_name:"wg-noduos",client_tunnel_address:"10.66.0.2/32",remote_subnet:"192.168.88.0/24"};
const profile={serverAddress:"10.66.0.1/24",serverPublicKey:"synthetic",endpointHost:"vpn.example.invalid",endpointPort:51820,clientPool:"10.66.0.0/24"};
test("host-address client receives explicit server route through its interface",()=>{
 const script=generate(tunnel,profile);
 assert.ok(script.includes('/ip/route add dst-address=10.66.0.1/32 gateway="wg-noduos"'));
 assert.ok(script.includes(':local nodeosRoute [/ip/route find where comment="NodeOS - servidor via WireGuard"]'));
 assert.ok(script.includes('dst-address="10.66.0.1/32" and gateway="wg-noduos" and disabled=no'));
 assert.ok(script.includes(':error "NodeOS: rota privada do servidor não foi criada"'));
 assert.ok(script.indexOf('/ip/route add')<script.indexOf('/ping 10.66.0.1'));
 assert.ok(!script.includes('dst-address=0.0.0.0/0'));
});
test("route uses configured server and interface, reconciles only its own managed route",()=>{
 const script=generate({...tunnel,interface_name:"wg-client"},{...profile,serverAddress:"10.90.0.1/24"});
 assert.ok(script.includes('dst-address=10.90.0.1/32 gateway="wg-client"'));
 assert.ok(!script.includes('/ip/route remove'));assert.ok(script.includes('/ip/route set $nodeosRoute'));
});
