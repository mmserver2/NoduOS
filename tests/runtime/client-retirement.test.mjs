import test from 'node:test';
import assert from 'node:assert/strict';
import {removeTunnelPeer} from '../../modules/condo-network/peer-removal.mjs';
import {routerRetirementScript} from '../../modules/condo-network/retirement.mjs';
const key='A'.repeat(43)+'=',other='B'.repeat(43)+'=';
const tunnel={id:'0520e48e-ae28-4c6c-bf17-96f76e9348b0',interface_name:'wg-client',peer_public_key:key,client_tunnel_address:'10.66.0.2/32',remote_subnet:'192.168.20.0/24',routing_mode:'legacy'};
const dump=(allowed='10.66.0.2/32,192.168.20.0/24',extra='')=>'private\tpublic\t443\toff\n'+[key,'(none)','192.0.2.1:51822',allowed,'1','100','100','25'].join('\t')+'\n'+extra;
test('owned peer removal is reversible after a database failure',async()=>{
 const calls=[];const change=await removeTunnelPeer({tunnel,interfaceName:'wg0',wg:async a=>{calls.push(a);return {stdout:a[0]==='show'?dump():''};},ip:async a=>{calls.push(a);return {stdout:a[0]==='-j'?'[{"dev":"wg0"}]':''};}});
 assert.ok(calls.some(a=>a.at(-1)==='remove'));await change.rollback();
 assert.ok(calls.some(a=>a.includes('allowed-ips')&&a.includes('192.0.2.1:51822')));
 assert.ok(calls.some(a=>a[0]==='route'&&a[1]==='add'));
});
test('foreign routes, unexpected peer ranges and overlapping peers prevent all writes',async()=>{
 for(const scenario of [{route:'[{"dev":"eth0"}]',dump:dump()},{route:'[]',dump:dump('0.0.0.0/0')},{route:'[]',dump:dump(undefined,[other,'(none)','(none)','192.168.20.0/23','0','0','0','0'].join('\t'))}]){
  const writes=[];
  await assert.rejects(removeTunnelPeer({tunnel,interfaceName:'wg0',wg:async a=>{if(a[0]!=='show')writes.push(a);return {stdout:scenario.dump};},ip:async a=>{if(a[0]!=='-j')writes.push(a);return {stdout:scenario.route};}}));
  assert.equal(writes.length,0);
 }
});
test('failed peer removal restores the route and peer',async()=>{
 const calls=[];let failed=false;
 await assert.rejects(removeTunnelPeer({tunnel,interfaceName:'wg0',wg:async a=>{calls.push(a);if(a.at(-1)==='remove'&&!failed){failed=true;throw Error('timeout');}return {stdout:a[0]==='show'?dump():''};},ip:async a=>{calls.push(a);return {stdout:a[0]==='-j'?'[{"dev":"wg0"}]':''};}}),/timeout/);
 assert.ok(calls.some(a=>a[1]==='add'));assert.ok(calls.some(a=>a.includes('allowed-ips')));
});
test('router retirement targets only the exact managed recovery identity',()=>{
 const script=routerRetirementScript(tunnel,{serverPublicKey:key});assert.match(script,/comment="NodeOS managed recovery"/);assert.ok(script.includes('NodeOS-'+tunnel.id+'-timer'));
 assert.doesNotMatch(script,/private-key|\/interface\/wireguard remove|\/ip\/route|\/ip\/firewall|reboot|connection remove/);
 assert.throws(()=>routerRetirementScript({id:'bad;reboot'}));
});
