import test from 'node:test';
import assert from 'node:assert/strict';
import {refreshFacialStatus} from './facial-status.mjs';
const device = {id:'one',ip_address:'192.168.20.2',status:'online',api_port:80,requires_tunnel:true};
test('stale online becomes offline when routed outside tunnel',async()=>{
 const [row]=await refreshFacialStatus([device],{interfaceName:'wg0',routeInterface:async()=> 'eth0',tcpOpen:async()=>{throw Error('must not probe wrong route');}});
 assert.equal(row.status,'offline');assert.ok(row.status_checked_at);assert.equal(row.requires_tunnel,undefined);
});
test('unresponsive device is offline despite tunnel route',async()=>{assert.equal((await refreshFacialStatus([device],{interfaceName:'wg0',routeInterface:async()=> 'wg0',tcpOpen:async()=>false}))[0].status,'offline');});
test('reachable facial is online',async()=>{assert.equal((await refreshFacialStatus([device],{interfaceName:'wg0',routeInterface:async()=> 'wg0',tcpOpen:async()=>true}))[0].status,'online');});
test('route failure stays offline',async()=>{assert.equal((await refreshFacialStatus([device],{interfaceName:'wg0',routeInterface:async()=>{throw Error('unavailable');}}))[0].status,'offline');});
