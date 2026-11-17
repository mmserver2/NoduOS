import test from 'node:test';
import assert from 'node:assert/strict';
import {registeredCamera,inventory} from '../../modules/condo-network/vision-registry.mjs';
const id=n=>`${String(n).padStart(8,'0')}-1234-4234-8234-123456789abc`;
const camera={id:id(1),tenant_id:id(2),context_id:id(3),condominium_id:id(4),tunnel_id:id(5),kind:'camera',name:'Portao',profile_id:'intelbras.im7',ip_address:'192.168.20.10',api_scheme:'rtsp',api_port:554,tunnel_status:'active',remote_subnet:'192.168.20.0/24',routing_mode:'legacy',client_tunnel_address:'10.66.0.2/32'};
const credentials={username:'camera',password:'secret@?#&'};
test('manifest reuses all existing IDs but never exports camera credentials',()=>{
 const descriptor=registeredCamera(camera,credentials,'10.0.0.119');
 assert.equal(new URL(descriptor.source).hostname,'192.168.20.10');
 assert.equal(decodeURIComponent(new URL(descriptor.source).password),credentials.password);
 const feed=inventory([descriptor.public]);
 assert.equal(feed.cameras[0].id,camera.id);assert.equal(feed.cameras[0].tenantId,camera.tenant_id);
 assert.doesNotMatch(JSON.stringify(feed),/secret|camera:|192\.168/);
 assert.match(feed.cameras[0].rtsp,/10\.0\.0\.119:8554\/vision_cam_/);
});
test('overlapping client camera IPs produce different transport and stream IDs',()=>{
 const a=registeredCamera({...camera,routing_mode:'mapped',virtual_subnet:'10.200.0.0/24'},credentials,'10.0.0.119');
 const b=registeredCamera({...camera,id:id(6),tenant_id:id(7),tunnel_id:id(8),routing_mode:'mapped',virtual_subnet:'10.200.2.0/24',client_tunnel_address:'10.66.0.3/32'},credentials,'10.0.0.119');
 assert.equal(a.address,'10.200.0.10');assert.equal(b.address,'10.200.2.10');
 assert.notEqual(a.public.key,b.public.key);assert.notEqual(a.alias,b.alias);
});
test('disabled, unsupported or foreign cameras cannot enter the vision inventory',()=>{
 assert.equal(registeredCamera({...camera,integration_state:{vision:{enabled:false}}},credentials,'10.0.0.119'),null);
 assert.equal(registeredCamera({...camera,tunnel_status:'disabled'},credentials,'10.0.0.119'),null);
 assert.equal(registeredCamera({...camera,profile_id:'hikvision.ds-2cd2043g2-i'},credentials,'10.0.0.119'),null);
 assert.throws(()=>registeredCamera({...camera,ip_address:'192.168.30.10'},credentials,'10.0.0.119'));
 assert.throws(()=>registeredCamera({...camera,id:'../../bad'},credentials,'10.0.0.119'));
 assert.throws(()=>inventory([{id:'one',key:'same'},{id:'two',key:'same'}]));
});
