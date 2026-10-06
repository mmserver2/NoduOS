import test, {before, after} from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import {rotateSession} from "../../modules/core-platform/runtime.mjs";
const database=process.env.NODEOS_SESSION_TEST_DB;
if(!/^noduos_verify_session_[0-9]{8}$/.test(database||"")) throw new Error("Dedicated empty database required");
const pool=new pg.Pool({database,host:"/var/run/postgresql",max:4});
const command={sessionId:"session",userId:"actor",tenantId:"tenant",contextId:"context",previousRefreshHash:"a".repeat(64),nextAccessHash:"b".repeat(64),nextRefreshHash:"c".repeat(64),accessTtlSeconds:900,refreshTtlSeconds:3600};
before(async()=>{
  assert.equal((await pool.query("SELECT to_regnamespace('core') AS name")).rows[0].name,null,"Database must be empty");
  await pool.query(`CREATE SCHEMA core; CREATE TABLE core.user_sessions(id text PRIMARY KEY,user_id text,tenant_id text,context_id text,access_token_hash text,refresh_token_hash text,access_expires_at timestamptz,refresh_expires_at timestamptz,last_seen_at timestamptz,revoked_at timestamptz)`);
});
after(async()=>pool.end());
async function reset(){await pool.query("TRUNCATE core.user_sessions");await pool.query("INSERT INTO core.user_sessions(id,user_id,tenant_id,context_id,refresh_token_hash,refresh_expires_at) VALUES('session','actor','tenant','context',$1,now()+interval '1 hour')",[command.previousRefreshHash]);}
test("concurrent transactions consume refresh only once",async()=>{
  await reset();const first=await pool.connect();const second=await pool.connect();
  try{
    await first.query("BEGIN");await second.query("BEGIN");
    await rotateSession(first,command);
    const blocked=assert.rejects(rotateSession(second,command),{code:"REFRESH_INVALID"});
    await first.query("COMMIT");await blocked;await second.query("ROLLBACK");
    assert.equal((await pool.query("SELECT refresh_token_hash FROM core.user_sessions")).rows[0].refresh_token_hash,command.nextRefreshHash);
  }finally{await first.query("ROLLBACK");await second.query("ROLLBACK");first.release();second.release();}
});
test("expired, revoked and wrong scope sessions cannot rotate",async()=>{
  for(const patch of [{tenantId:"other"},{contextId:"other"},{userId:"other"}]){
    await reset();await assert.rejects(rotateSession(pool,{...command,...patch}),{code:"REFRESH_INVALID"});
  }
  for(const sql of ["revoked_at=now()","refresh_expires_at=now()-interval '1 second'"]){
    await reset();await pool.query(`UPDATE core.user_sessions SET ${sql}`);await assert.rejects(rotateSession(pool,command),{code:"REFRESH_INVALID"});
  }
});
test("rolled back rotation preserves original token",async()=>{
  await reset();const client=await pool.connect();
  try{await client.query("BEGIN");await rotateSession(client,command);await client.query("ROLLBACK");await rotateSession(client,command);}finally{client.release();}
});
