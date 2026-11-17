import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePeers} from '../../infra/scripts/restore-wireguard.mjs';
const key=n=>Buffer.alloc(32,n).toString('base64');
test('recovery accepts independent virtual ranges and preserves legacy peers',()=>{
 const rows=[{peer_public_key:key(1),client_tunnel_address:'10.66.0.2/32',remote_subnet:'192.168.20.0/24'},{peer_public_key:key(2),client_tunnel_address:'10.66.0.3/32',remote_subnet:'10.200.2.0/24'}];
 assert.equal(validatePeers(rows),rows);
});
test('recovery refuses duplicate keys, identical and nested ranges before any command',()=>{
 const first={peer_public_key:key(1),client_tunnel_address:'10.66.0.2/32',remote_subnet:'10.200.0.0/23'};
 for(const other of [{...first,client_tunnel_address:'10.66.0.3/32',remote_subnet:'10.200.2.0/24'},
 {peer_public_key:key(2),client_tunnel_address:'10.66.0.3/32',remote_subnet:'10.200.0.0/24'},
 {peer_public_key:key(2),client_tunnel_address:'10.66.0.3/32',remote_subnet:'0.0.0.0/0'}])assert.throws(()=>validatePeers([first,other]));
});
