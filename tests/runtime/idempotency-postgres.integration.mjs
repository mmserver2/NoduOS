import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { executeIdempotent } from "../../apps/api/src/idempotency.mjs";

// Dedicated, empty database only. Never uses the application DATABASE_URL.
const database = process.env.NODEOS_IDEMPOTENCY_TEST_DB;
if (!/^noduos_verify_idempotency_[0-9]{8}$/.test(database || "")) throw new Error("A dedicated test database is required");
const pool = new pg.Pool({database, host:"/var/run/postgresql", max:4});
const session = {tenantId:"00000000-0000-4000-8000-000000000001",contextId:"00000000-0000-4000-8000-000000000002",userId:"00000000-0000-4000-8000-000000000003"};
const input = {name:"Verification only"};
const operation = "spaces.create";
let effects = 0;
const effect = async () => ({status:201, body:{id:++effects}});

before(async () => {
  const check = await pool.query("SELECT to_regnamespace('core') AS namespace");
  if (check.rows[0].namespace !== null) throw new Error("Test database must be empty");
  await pool.query(`CREATE SCHEMA core;
    CREATE TABLE core.idempotency_keys (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id uuid NOT NULL, context_id uuid NOT NULL, operation text NOT NULL,
      idempotency_key text NOT NULL, created_by uuid NOT NULL,
      response_status integer, response_body jsonb, completed_at timestamptz,
      UNIQUE(tenant_id,context_id,operation,idempotency_key));`);
  const migration = await readFile(new URL("../../infra/migrations/005_idempotency_fingerprint.sql",import.meta.url),"utf8");
  await pool.query(migration);
  await pool.query(migration);
});
after(async () => pool.end());
async function transaction(key, scope = session, data = input, execute = effect) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await executeIdempotent(client,key,scope,operation,data,execute);
    await client.query("COMMIT");
    return result;
  } catch(error) {
    await client.query("ROLLBACK"); throw error;
  } finally { client.release(); }
}

test("two concurrent transactions produce one effect and one replay", async () => {
  let entered;
  const firstEntered = new Promise(resolve => {entered = resolve;});
  let release;
  const canCommit = new Promise(resolve => {release = resolve;});
  const beforeEffects = effects;
  const first = transaction("concurrent-command-001",session,input,async()=>{entered(); await canCommit; return effect();});
  await firstEntered;
  const second = transaction("concurrent-command-001");
  // The second transaction may begin before or after COMMIT; both must deduplicate.
  release();
  const results = await Promise.all([first,second]);
  assert.equal(effects,beforeEffects+1);
  assert.deepEqual(results[0].body,results[1].body);
  assert.deepEqual(results.map(r=>r.replayed).sort(),[false,true]);
});
test("different payload and actor conflict without leaking cached response", async () => {
  await transaction("conflicting-command-001");
  await assert.rejects(transaction("conflicting-command-001",session,{name:"Other"}),{code:"IDEMPOTENCY_CONFLICT"});
  await assert.rejects(transaction("conflicting-command-001",{...session,userId:"00000000-0000-4000-8000-000000000004"}),{code:"IDEMPOTENCY_CONFLICT"});
});
test("tenant/context scopes do not replay one another", async () => {
  const a=await transaction("scope-command-001");
  const b=await transaction("scope-command-001",{...session,contextId:"00000000-0000-4000-8000-000000000005"});
  const c=await transaction("scope-command-001",{...session,tenantId:"00000000-0000-4000-8000-000000000006"});
  assert.equal(a.replayed||b.replayed||c.replayed,false);
  assert.notEqual(a.body.id,b.body.id); assert.notEqual(a.body.id,c.body.id);
});
test("failed transaction rolls back key, permitting a safe new attempt", async () => {
  await assert.rejects(transaction("rollback-command-001",session,input,async()=>{throw new Error("controlled failure");}),/controlled failure/);
  const result=await transaction("rollback-command-001");
  assert.equal(result.replayed,false);
});
test("legacy row is preserved and cannot be replayed without original fingerprint", async () => {
  await pool.query("INSERT INTO core.idempotency_keys(tenant_id,context_id,operation,idempotency_key,created_by,response_status,response_body) VALUES($1,$2,$3,$4,$5,201,'{}')",[session.tenantId,session.contextId,operation,"legacy-command-001",session.userId]);
  await assert.rejects(transaction("legacy-command-001"),{code:"IDEMPOTENCY_CONFLICT"});
  const row=await pool.query("SELECT request_fingerprint FROM core.idempotency_keys WHERE idempotency_key='legacy-command-001'");
  assert.equal(row.rows[0].request_fingerprint,null);
});
test("database rejects malformed fingerprints",async()=>{
  await assert.rejects(pool.query("UPDATE core.idempotency_keys SET request_fingerprint='invalid' WHERE idempotency_key='legacy-command-001'"),{code:"23514"});
});
