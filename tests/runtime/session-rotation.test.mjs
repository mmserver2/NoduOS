import test from "node:test";
import assert from "node:assert/strict";
import { rotateSession } from "../../modules/core-platform/runtime.mjs";

const command={sessionId:"session",userId:"actor",tenantId:"tenant",contextId:"context",previousRefreshHash:"a".repeat(64),nextAccessHash:"b".repeat(64),nextRefreshHash:"c".repeat(64),accessTtlSeconds:900,refreshTtlSeconds:3600};
test("rotation binds old hash, actor and both context scopes",async()=>{
  let seen;
  await rotateSession({async query(sql,params){seen={sql,params}; return {rowCount:1};}},command);
  assert.deepEqual(seen.params.slice(4),[command.sessionId,command.previousRefreshHash,command.userId,command.tenantId,command.contextId]);
  assert.match(seen.sql,/refresh_token_hash=\$6/);
  assert.match(seen.sql,/revoked_at IS NULL/);
  assert.match(seen.sql,/refresh_expires_at>clock_timestamp\(\)/);
});
test("consumed, expired or revoked token fails closed",async()=>{
  await assert.rejects(rotateSession({async query(){return {rowCount:0};}},command),{status:401,code:"REFRESH_INVALID"});
});
test("invalid input cannot reach persistence",async()=>{
  const client={query(){assert.fail("invalid command reached storage");}};
  for(const patch of [{userId:""},{previousRefreshHash:"invalid"},{accessTtlSeconds:0},{refreshTtlSeconds:1.5}]) {
    await assert.rejects(rotateSession(client,{...command,...patch}),{status:401,code:"REFRESH_INVALID"});
  }
});
