import test from 'node:test';
import assert from 'node:assert/strict';
import {insertAllocatedTunnel} from '../../apps/api/src/tunnel-allocation.mjs';

test('allocation skips globally occupied addresses without reading other tenants',async()=>{
  const addresses=[];
  const client={query:async(sql,args)=>{
    assert.match(sql,/ON CONFLICT \(client_tunnel_address\) DO NOTHING RETURNING \*/);
    assert.doesNotMatch(sql,/SELECT|DO UPDATE/);
    addresses.push(args[6]);
    return args[6]==='10.66.0.2/32'?{rowCount:0,rows:[]}:{rowCount:1,rows:[{client_tunnel_address:args[6]}]};
  }};
  assert.equal((await insertAllocatedTunnel(client,{})).client_tunnel_address,'10.66.0.3/32');
  assert.deepEqual(addresses,['10.66.0.2/32','10.66.0.3/32']);
});
test('pool exhaustion is bounded and excludes server and broadcast',async()=>{
  const addresses=[];
  assert.equal(await insertAllocatedTunnel({query:async(_,args)=>{addresses.push(args[6]);return {rowCount:0,rows:[]};}},{}),null);
  assert.equal(addresses.length,253);
  assert.equal(addresses[0],'10.66.0.2/32');
  assert.equal(addresses.at(-1),'10.66.0.254/32');
});
test('database errors other than address conflicts propagate',async()=>{
  const error=Object.assign(new Error('scope violation'),{code:'42501'});
  await assert.rejects(()=>insertAllocatedTunnel({query:async()=>{throw error;}},{}),error);
});
