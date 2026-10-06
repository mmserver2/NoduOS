import test from "node:test";
import assert from "node:assert/strict";
import { createSingleFlight } from "../../apps/web/src/session-refresh.ts";

test("concurrent refresh consumers share one request and one result", async () => {
  let resolve;
  let calls = 0;
  const coordinator = createSingleFlight(() => {calls++; return new Promise(done => {resolve=done;});});
  const first=coordinator.run(); const second=coordinator.run();
  assert.equal(first,second); assert.equal(coordinator.pending(),first);
  await Promise.resolve(); assert.equal(calls,1);
  resolve("new session");
  assert.equal(await first,"new session"); assert.equal(await second,"new session");
  assert.equal(coordinator.pending(),null);
});
test("a rejected refresh releases the gate and permits a new attempt", async () => {
  let calls=0;
  const coordinator=createSingleFlight(async()=>{calls++; if(calls===1) throw new Error("expired"); return "renewed";});
  await assert.rejects(coordinator.run(),/expired/);
  assert.equal(coordinator.pending(),null);
  assert.equal(await coordinator.run(),"renewed");
  assert.equal(calls,2);
});
test("logout can await the token issued by an in-flight refresh", async () => {
  let resolve;
  const coordinator=createSingleFlight(()=>new Promise(done=>{resolve=done;}));
  const result=coordinator.run();
  const pendingAtLogout=coordinator.pending();
  await Promise.resolve(); resolve("token-to-revoke");
  assert.equal(await pendingAtLogout,"token-to-revoke");
  await result;
});
