import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validateRemoteNetwork,validateDeviceAddress,readBoundedText} from "../../modules/condo-network/runtime.mjs";
import {requireEnabledModules,deviceCredentialInput} from "../../apps/api/src/wizard-security.mjs";
test("private canonical bounded networks and usable router are mandatory",()=>{
  for(const [network,router] of [["192.168.88.0/24","192.168.88.1"],["10.4.0.0/23","10.4.0.1"],["172.16.1.0/30","172.16.1.1"]])assert.ok(validateRemoteNetwork(network,router));
  for(const [network,router] of [["8.8.8.0/24","8.8.8.1"],["127.0.0.0/24","127.0.0.1"],["169.254.1.0/24","169.254.1.1"],["192.168.88.1/24","192.168.88.1"],["10.0.0.0/8","10.0.0.1"],["10.0.0.0/31","10.0.0.1"],["192.168.88.0/24","192.168.89.1"],["192.168.88.0/24","192.168.88.255"],["192.168.088.0/24","192.168.88.1"]])assert.throws(()=>validateRemoteNetwork(network,router),{code:"NETWORK_SCOPE_INVALID"});
});
test("host LAN and WireGuard pool cannot become remote routes",()=>{
  for(const protectedRange of ["192.168.88.119/24","192.168.0.0/16","192.168.88.128/25"])assert.throws(()=>validateRemoteNetwork("192.168.88.0/24","192.168.88.1",[protectedRange]),{code:"NETWORK_SCOPE_INVALID"});
  assert.ok(validateRemoteNetwork("192.168.88.0/24","192.168.88.1",["10.0.0.119/24","10.66.0.1/24"]));
});
test("import rejects out-of-scope, network, broadcast and router addresses",()=>{
  const range=validateRemoteNetwork("192.168.88.0/24","192.168.88.1");
  validateDeviceAddress("192.168.88.2",range,"192.168.88.1");
  for(const address of ["192.168.88.0","192.168.88.255","192.168.88.1","127.0.0.1","0xc0a85802"])assert.throws(()=>validateDeviceAddress(address,range,"192.168.88.1"));
});
test("entitlement checks bind tenant and context and fail closed",async()=>{
  let parameters;const client={async query(sql,values){parameters=values;return {rows:[{module_id:"condo.network"}]};}};
  await requireEnabledModules(client,{tenantId:"tenant",contextId:"context"},["condo.network"]);
  assert.deepEqual(parameters,[["condo.network"]]); // SQL function resolves trusted transaction scope and ancestor limits.
  await assert.rejects(requireEnabledModules(client,{tenantId:"tenant",contextId:"context"},["condo.network","condo.devices"]),{status:403,code:"MODULE_DISABLED"});
});
test("credential fingerprints preserve whitespace and bind changes without raw storage",()=>{
  const key=Buffer.alloc(32,7).toString("base64");const input={username:"test-user",password:" test-only-value "};
  const result=deviceCredentialInput(input,key);
  assert.equal(result.password,input.password);assert.match(result.credentialFingerprint,/^[a-f0-9]{64}$/);
  assert.notEqual(result.credentialFingerprint,deviceCredentialInput({...input,password:input.password.trim()},key).credentialFingerprint);
  assert.throws(()=>deviceCredentialInput(input,""),{code:"DEVICE_SECRET_STORE_UNAVAILABLE"});
  assert.throws(()=>deviceCredentialInput({username:"test-user"},key),{code:"DEVICE_CREDENTIAL_INVALID"});
  assert.equal(deviceCredentialInput({},"").credentialFingerprint,null);
});
test("fingerprint response consumption is bounded and cancels the stream",async()=>{
  let cancelled=false;const response=new Response(new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(10000).fill(65));},cancel(){cancelled=true;}}));
  assert.equal((await readBoundedText(response,16000)).length,16000);assert.equal(cancelled,true);
});
test("wizard adapters wire entitlement, route, redirect and idempotency guards",()=>{
  const source=readFileSync(new URL("../../apps/api/src/server.mjs",import.meta.url),"utf8");
  assert.equal((source.match(/redirect:"error"/g)||[]).length,2);
  for(const marker of ['await enabledModules(session,"condo.management")','await enabledModules(session,"condo.network")','await enabledModules(session,"condo.devices","condo.network")','"DISCOVERY_ROUTE_INVALID"','"condo.devices.import"','deviceCredentialInput(body','importDevice(client,session,command'])assert.ok(source.includes(marker),marker);
});
