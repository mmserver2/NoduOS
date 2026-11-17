import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePeers} from './restore-wireguard.mjs';
const peer = {peer_public_key:'A'.repeat(43)+'=',client_tunnel_address:'10.66.0.2/32',remote_subnet:'192.168.20.0/24'};
test('valid registered peer and empty inventory',()=>{assert.equal(validatePeers([peer]).length,1);assert.deepEqual(validatePeers([]),[]);});
test('reject default route and malformed network before mutation',()=>{for(const remote_subnet of ['0.0.0.0/0','999.1.1.1/24','192.168.20.0/24; reboot']) assert.throws(()=>validatePeers([{...peer,remote_subnet}]));});
test('reject duplicate registrations and malformed keys',()=>{assert.throws(()=>validatePeers([peer,peer]));assert.throws(()=>validatePeers([{...peer,peer_public_key:'bad'}]));});
