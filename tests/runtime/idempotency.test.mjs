import test from "node:test";
import assert from "node:assert/strict";
import { commandFingerprint, executeIdempotent } from "../../apps/api/src/idempotency.mjs";

const session = {tenantId: "tenant-a", contextId: "context-a", userId: "actor-a"};
const input = {name: "Example", details: {b: 2, a: 1}};
const key = "test-command-key-0001";
const operation = "spaces.create";
const outcome = {status: 201, body: {id: "resource-1"}};
const record = () => ({created_by: session.userId, request_fingerprint: commandFingerprint(session, operation, input), response_status: 201, response_body: outcome.body});
function clientWith(existing) {
  const calls = [];
  return {calls, async query(sql, params) {
    calls.push({sql, params});
    if (sql.startsWith("INSERT")) return {rowCount: existing ? 0 : 1, rows: existing ? [] : [{id: 1}]};
    if (sql.startsWith("SELECT")) return {rowCount: 1, rows: [existing]};
    return {rowCount: 1, rows: []};
  }};
}

test("fingerprint ignores object key order, preserving arrays and values", () => {
  assert.equal(commandFingerprint(session, operation, input), commandFingerprint(session, operation, {details: {a: 1,b: 2}, name: "Example"}));
  assert.notEqual(commandFingerprint(session, operation, [1,2]), commandFingerprint(session, operation, [2,1]));
  assert.notEqual(commandFingerprint(session, operation, null), commandFingerprint(session, operation, "null"));
});
test("fingerprint binds tenant, context, actor, operation and input", () => {
  const base = commandFingerprint(session, operation, input);
  for (const field of ["tenantId", "contextId", "userId"]) assert.notEqual(base, commandFingerprint({...session, [field]: "other"}, operation, input));
  assert.notEqual(base, commandFingerprint(session, "other.create", input));
  assert.notEqual(base, commandFingerprint(session, operation, {...input, name: "Other"}));
});
test("missing scope and non-JSON input fail closed", () => {
  assert.throws(() => commandFingerprint({...session,userId:""}, operation, input), {code:"IDEMPOTENCY_SCOPE_REQUIRED"});
  assert.throws(() => commandFingerprint(session, operation, undefined), {code:"IDEMPOTENCY_INPUT_INVALID"});
  assert.throws(() => commandFingerprint(session, operation, {bad: Infinity}), {code:"IDEMPOTENCY_INPUT_INVALID"});
  const cycle = {}; cycle.self = cycle;
  assert.throws(() => commandFingerprint(session, operation, cycle), {code:"IDEMPOTENCY_INPUT_INVALID"});
});
test("new command records fingerprint before executing and caches outcome", async () => {
  const client = clientWith(null); let executed = 0;
  const result = await executeIdempotent(client,key,session,operation,input,async()=>{
    assert.equal(client.calls.length,1); executed++; return outcome;
  });
  assert.equal(executed,1); assert.equal(result.replayed,false);
  assert.equal(client.calls[0].params[5],commandFingerprint(session,operation,input));
  assert.equal(client.calls[1].params[1],JSON.stringify(outcome.body));
});
test("same command replays without executing", async () => {
  const result = await executeIdempotent(clientWith(record()),key,session,operation,input,()=>assert.fail("must not execute"));
  assert.deepEqual(result,{...outcome,replayed:true});
});
for (const [name, change] of [
  ["different payload", {request_fingerprint: "0".repeat(64)}],
  ["different actor", {created_by:"actor-b"}],
  ["historical entry without fingerprint", {request_fingerprint:null}],
]) test(`${name} returns conflict, never previous response`, async () => {
  await assert.rejects(executeIdempotent(clientWith({...record(),...change}),key,session,operation,input,()=>assert.fail("must not execute")), {status:409,code:"IDEMPOTENCY_CONFLICT"});
});
test("unfinished command is not executed again", async () => {
  await assert.rejects(executeIdempotent(clientWith({...record(),response_body:null}),key,session,operation,input,()=>assert.fail("must not execute")), {status:409,code:"IDEMPOTENCY_IN_PROGRESS"});
});
test("invalid key is rejected before accessing database", async () => {
  const client = clientWith(null);
  await assert.rejects(executeIdempotent(client,"short",session,operation,input,()=>assert.fail("must not execute")),{status:400,code:"IDEMPOTENCY_KEY_REQUIRED"});
  assert.equal(client.calls.length,0);
});
test("failed operation does not persist successful outcome", async () => {
  const client = clientWith(null);
  await assert.rejects(executeIdempotent(client,key,session,operation,input,async()=>{throw new Error("operation failed");}),/operation failed/);
  assert.equal(client.calls.length,1);
});
