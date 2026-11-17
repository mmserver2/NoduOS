import test from 'node:test';
import assert from 'node:assert/strict';
import {allocatedVirtualSubnet,transportAddress,transportSubnet,peerAllowedIps,resolveDeviceAddress} from '../../modules/condo-network/transport.mjs';
import {assertPeerIsolation,syncTunnelPeer} from '../../modules/condo-network/peer-activation.mjs';
import {mikrotikScript,configurationArtifacts} from '../../modules/condo-network/provisioning.mjs';
const key=Buffer.alloc(32,3).toString('base64'),otherKey=Buffer.alloc(32,4).toString('base64');
const legacy={id:'12345678-1234-4234-8234-123456789abc',interface_name:'wg-client',router_ip:'192.168.20.1',remote_subnet:'192.168.20.0/24',client_tunnel_address:'10.66.0.2/32',peer_public_key:key};
const mapped={...legacy,routing_mode:'mapped',virtual_subnet:'10.200.0.0/24'};
const profile={serverPublicKey:Buffer.alloc(32,1).toString('base64'),serverAddress:'10.66.0.1/24',clientPool:'10.66.0.0/24',endpointHost:'vpn.example.com',endpointPort:443};

test('same real camera address resolves differently for each installation and reverses',()=>{
 const second={...mapped,client_tunnel_address:'10.66.0.3/32',virtual_subnet:'10.200.2.0/24'};
 assert.equal(transportAddress(mapped,'192.168.20.10'),'10.200.0.10');
 assert.equal(transportAddress(second,'192.168.20.10'),'10.200.2.10');
 assert.equal(transportAddress(second,'10.200.2.10',{reverse:true}),'192.168.20.10');
 assert.equal(transportAddress(legacy,'192.168.20.10'),'192.168.20.10');
 assert.equal(peerAllowedIps(mapped),'10.66.0.2/32,10.200.0.0/24');
});
test('allocation supports all existing network sizes without overlaps',()=>{
 for(let host=2;host<=254;host++)for(let prefix=23;prefix<=30;prefix++){
  const net=`192.168.20.0/${prefix}`;
  const subnet=allocatedVirtualSubnet(`10.66.0.${host}/32`,net);
  const t={...mapped,client_tunnel_address:`10.66.0.${host}/32`,remote_subnet:net,virtual_subnet:subnet};
  assert.equal(transportSubnet(t),subnet);
  assert.equal(transportAddress(t,transportAddress(t,'192.168.20.1'),{reverse:true}),'192.168.20.1');
 }
});
test('out of range, foreign mapping and untrusted addresses fail closed',()=>{
 for(const ip of ['192.168.21.10','192.168.20.0','192.168.20.255','192.168.20.1; reboot','010.0.0.1'])assert.throws(()=>transportAddress(mapped,ip));
 for(const virtual_subnet of ['10.200.2.0/24','10.200.0.0/23','0.0.0.0/0','10.200.0.0/24\nreboot'])assert.throws(()=>transportSubnet({...mapped,virtual_subnet}));
 assert.throws(()=>transportSubnet({...mapped,routing_mode:'unknown'}));
});
test('database lookup uses tenant/context and authorized device ID, never caller-supplied camera IP',async()=>{
 let args,sql;
 const client={query:async(q,v)=>{sql=q;args=v;return {rows:[{...mapped,ip_address:'192.168.20.10'}]};}};
 assert.equal(await resolveDeviceAddress(client,{tenantId:'tenant-a',contextId:'context-a'},'device-a'),'10.200.0.10');
 assert.deepEqual(args,['device-a','tenant-a','context-a']);
 assert.match(sql,/d.tenant_id=\$2 AND d.context_id=\$3/);
 await assert.rejects(resolveDeviceAddress({query:async()=>({rows:[]})},{tenantId:'other',contextId:'other'},'device-a'),{code:'NOT_FOUND'});
 assert.equal(await resolveDeviceAddress({query:async()=>({rows:[{ip_address:null}]})},{tenantId:'tenant-a',contextId:'context-a'},'unconfigured-device'),null);
});
test('peer selection refuses duplicate or nested ranges before runtime mutation',()=>{
 assert.throws(()=>assertPeerIsolation([{key:otherKey,allowed:['192.168.20.0/24']}],key,peerAllowedIps(legacy)),{code:'TUNNEL_ROUTE_CONFLICT'});
 assert.throws(()=>assertPeerIsolation([{key:otherKey,allowed:['10.200.0.0/23']}],key,peerAllowedIps(mapped)));
 assert.doesNotThrow(()=>assertPeerIsolation([{key:otherKey,allowed:['10.200.2.0/24']}],key,peerAllowedIps(mapped)));
});
test('runtime activation rolls back a failed route change and never replaces another route',async()=>{
 const calls=[];
 const wg=async args=>{calls.push(['wg',args]);return {stdout:args[0]==='show'?`${key}\t10.66.0.2/32, 192.168.20.0/24\n`:''};};
 const ip=async args=>{calls.push(['ip',args]);if(args[0]==='-j')return {stdout:'[]'};if(args[1]==='add')throw new Error('route failed');return {stdout:''};};
 await assert.rejects(syncTunnelPeer({tunnel:mapped,publicKey:key,interfaceName:'wg0',wg,ip}),/route failed/);
 assert.ok(calls.some(([cmd,args])=>cmd==='wg'&&args.includes('10.66.0.2/32,192.168.20.0/24')));
 const noWrites=[];
 await assert.rejects(syncTunnelPeer({tunnel:mapped,publicKey:key,interfaceName:'wg0',wg:async a=>{noWrites.push(a);return {stdout:''};},ip:async()=>({stdout:'[{"dev":"eth0"}]'})}),{code:'TUNNEL_ROUTE_CONFLICT'});
 assert.equal(noWrites.length,1);
});
test('activation can be reversed after a later database transaction failure',async()=>{
 const calls=[];
 const result=await syncTunnelPeer({tunnel:{...mapped,peer_public_key:null},publicKey:key,interfaceName:'wg0',wg:async a=>{calls.push(a);return {stdout:''};},ip:async a=>{calls.push(a);return {stdout:a[0]==='-j'?'[]':''};}});
 await result.rollback();
 assert.ok(calls.some(a=>a[0]==='route'&&a[1]==='del'));
 assert.ok(calls.some(a=>a.at(-1)==='remove'));
});
test('mapped provisioning is scoped, idempotent, and never grants LAN membership or changes WAN/recovery',()=>{
 const script=mikrotikScript(mapped,profile);
 for(const marker of ['dst-address=10.200.0.0/24','to-addresses=192.168.20.0/24','to-addresses=192.168.20.1','src-address=10.66.0.1/32','in-interface=wg-client','managed rule changed; review required','action=drop'])assert.ok(script.includes(marker),marker);
 assert.doesNotMatch(script,/\/interface\/list\/member|private-key=|\/system reboot|\/ip\/route (?:remove|set)|\/ip\/firewall\/nat remove/);
 const metadata=configurationArtifacts(mapped,profile);
 assert.equal(metadata.installationStatus,'not_verified');assert.equal(metadata.translatedRouterAddress,'10.200.0.1');
 assert.doesNotMatch(mikrotikScript(legacy,profile),/netmap/);
});
