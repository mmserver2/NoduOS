import test from "node:test";
import assert from "node:assert/strict";
import {mikrotikScript as generate} from '../../modules/condo-network/provisioning.mjs';
const tunnel={id:'12345678-1234-4234-8234-123456789abc',name:"Synthetic tunnel",interface_name:"wg-noduos",client_tunnel_address:"10.66.0.2/32",remote_subnet:"192.168.88.0/24"};
const profile={serverAddress:"10.66.0.1/24",serverPublicKey:Buffer.alloc(32,2).toString('base64'),endpointHost:"vpn.example.invalid",endpointPort:51820,clientPool:"10.66.0.0/24"};
test("host-address client receives explicit server route through its interface",()=>{
 const script=generate(tunnel,profile);
 assert.ok(script.includes('/ip/route add dst-address=10.66.0.1/32 gateway="wg-noduos"'));
 assert.ok(script.includes('dst-address=10.66.0.1/32] do='));
 assert.ok(script.includes('[:tostr [/ip/route get $r gateway]] = "wg-noduos"'));
 assert.ok(script.includes(':error "NodeOS: rota privada do servidor nao foi criada"'));
 assert.ok(script.indexOf('/ip/route add')<script.indexOf(':put ("NODEOS|'));
 assert.ok(!script.includes('NodeOS managed recovery'));
 assert.ok(!script.includes('dst-address=0.0.0.0/0'));
});
test("route uses configured server and interface without rewriting legacy duplicates",()=>{
 const script=generate({...tunnel,interface_name:"wg-client"},{...profile,serverAddress:"10.90.0.1/24"});
 assert.ok(script.includes('dst-address=10.90.0.1/32 gateway="wg-client"'));
 assert.ok(!script.includes('/ip/route remove'));assert.ok(!script.includes('/ip/route set'));
 assert.ok(!script.includes(':local nodeosRoute [/ip/route find where comment='));
});
