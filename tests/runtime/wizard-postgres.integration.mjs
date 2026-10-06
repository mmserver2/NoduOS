import test,{before,after} from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import {executeIdempotent} from "../../apps/api/src/idempotency.mjs";
import {requireEnabledModules} from "../../apps/api/src/wizard-security.mjs";
import {importDevice} from "../../modules/condo-devices/runtime.mjs";
const database=process.env.NODEOS_WIZARD_TEST_DB;
if(!/^noduos_verify_wizard_[0-9]{8}$/.test(database||""))throw new Error("Dedicated empty test database required");
const pool=new pg.Pool({database,host:"/var/run/postgresql",max:4});
const scope={tenantId:"00000000-0000-4000-8000-000000000001",contextId:"00000000-0000-4000-8000-000000000002",userId:"00000000-0000-4000-8000-000000000003"};
const command={condominiumId:"00000000-0000-4000-8000-000000000004",ipAddress:"192.168.88.10",name:"Synthetic device",kind:"camera",vendor:"test",protocol:"rtsp",scheme:"rtsp",port:554,credentialFingerprint:"f".repeat(64)};
let secretWrites=0;
before(async()=>{
  assert.equal((await pool.query("SELECT to_regnamespace('core') AS name")).rows[0].name,null);
  await pool.query(`CREATE SCHEMA core; CREATE SCHEMA ops;
  CREATE TABLE core.idempotency_keys(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,tenant_id uuid,context_id uuid,operation text,idempotency_key text,created_by uuid,request_fingerprint text,response_status integer,response_body jsonb,completed_at timestamptz,UNIQUE(tenant_id,context_id,operation,idempotency_key));
  CREATE TABLE core.module_entitlements(tenant_id uuid,context_id uuid,module_id text,enabled boolean);
  CREATE TABLE ops.devices(id uuid PRIMARY KEY,tenant_id uuid,context_id uuid,condominium_id uuid,name text,kind text,status text,ip_address inet,vendor text,integration_protocol text,api_scheme text,api_port integer,credential_secret_ref text,created_at timestamptz DEFAULT now(),UNIQUE(tenant_id,context_id,condominium_id,ip_address));`);
});
after(async()=>pool.end());
async function run(key,input=command,audit=async()=>{}){
  const client=await pool.connect();
  try{await client.query("BEGIN");const result=await executeIdempotent(client,key,scope,"condo.devices.import",input,()=>importDevice(client,scope,input,{saveSecret:async(id)=>{secretWrites++;return `synthetic:${id}`;},audit}));await client.query("COMMIT");return result;}
  catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
}
test("same command concurrently imports once and does not expose credential reference",async()=>{
  const [first,second]=await Promise.all([run("wizard-identical-command"),run("wizard-identical-command")]);
  assert.equal(first.body.id,second.body.id);assert.equal(secretWrites,1);assert.equal([first,second].filter(item=>item.replayed).length,1);
  assert.equal(first.body.credential_secret_ref,undefined);assert.equal(first.body.credentialFingerprint,undefined);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM ops.devices")).rows[0].n,1);
});
test("different keys for same address serialize before credential write",async()=>{
  const start=secretWrites;const input={...command,ipAddress:"192.168.88.11"};
  const outcomes=await Promise.allSettled([run("wizard-different-key-1",input),run("wizard-different-key-2",input)]);
  assert.equal(outcomes.filter(item=>item.status==="fulfilled").length,1);
  assert.equal(outcomes.find(item=>item.status==="rejected").reason.code,"DEVICE_ALREADY_EXISTS");assert.equal(secretWrites,start+1);
});
test("changed credential fingerprint conflicts before effects",async()=>{
  const start=secretWrites;await assert.rejects(run("wizard-identical-command",{...command,credentialFingerprint:"e".repeat(64)}),{code:"IDEMPOTENCY_CONFLICT"});assert.equal(secretWrites,start);
});
test("missing key never reaches secret store",async()=>{
  const start=secretWrites;await assert.rejects(run(undefined),{code:"IDEMPOTENCY_KEY_REQUIRED"});assert.equal(secretWrites,start);
});
test("audit failure rolls back device and replay record, not external secret store",async()=>{
  const start=secretWrites;await assert.rejects(run("wizard-audit-failure",{...command,ipAddress:"192.168.88.12"},async()=>{throw new Error("synthetic audit failure");}),/synthetic audit failure/);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM ops.devices WHERE ip_address='192.168.88.12'")).rows[0].n,0);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM core.idempotency_keys WHERE idempotency_key='wizard-audit-failure'")).rows[0].n,0);
  assert.equal(secretWrites,start+1,"External secret writes are not claimed transactional");
});
test("disabled, missing and foreign-context entitlements deny access",async()=>{
  await pool.query("INSERT INTO core.module_entitlements VALUES($1,$2,'condo.network',true),($1,$2,'condo.devices',false)",[scope.tenantId,scope.contextId]);
  await requireEnabledModules(pool,scope,["condo.network"]);
  for(const [context,modules] of [[scope,["condo.devices"]],[scope,["condo.management"]],[{...scope,contextId:command.condominiumId},["condo.network"]]])await assert.rejects(requireEnabledModules(pool,context,modules),{code:"MODULE_DISABLED"});
});
