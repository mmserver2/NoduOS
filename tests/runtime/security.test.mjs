import test from 'node:test';
import assert from 'node:assert/strict';
import {derivePassword,hashPassword,safeIdempotencyKey,safeUuid,token,tokenHash,verifyPassword} from '../../apps/api/src/security.mjs';

test('password hashing is salted and verifiable',async()=>{
 // Generated test-only value, never an account credential.
 const password=`Test-${token(16)}-7!`;
 const first=await hashPassword(password), second=await hashPassword(password);
 assert.notEqual(first.salt,second.salt);assert.notEqual(first.hash,second.hash);
 assert.equal(await verifyPassword(password,first.salt,first.hash,first.params),true);
 assert.equal(await verifyPassword('wrong-password-value',first.salt,first.hash,first.params),false);
 assert.equal((await derivePassword(password,first.salt)).length,128);
});
test('new passwords require eight characters, uppercase, digit and symbol',async()=>{
 for(const value of ['Aa1!abc','abcde1!x','Abcdef!x','Abcdef12','Abcdef1 ']) await assert.rejects(hashPassword(value));
 const result=await hashPassword('Abcde1!x');
 assert.equal(await verifyPassword('Abcde1!x',result.salt,result.hash,result.params),true);
});
test('legacy eight-character credentials remain verifiable without weakening new passwords',async()=>{
 const params={N:16384,r:8,p:1,keylen:64,minimumLength:8},salt='12'.repeat(16);
 const hash=await derivePassword('testpass',salt,params);
 assert.equal(await verifyPassword('testpass',salt,hash,params),true);
 assert.equal(await verifyPassword('wrongpas',salt,hash,params),false);
 await assert.rejects(hashPassword('testpass'));await assert.rejects(derivePassword('short',salt,params));
 assert.equal(await verifyPassword('testpass',salt,hash,{...params,minimumLength:7}),false);
});
test('opaque tokens are random and only hashes are persisted',()=>{
 const first=token(32),second=token(32);assert.notEqual(first,second);assert.match(first,/^[A-Za-z0-9_-]+$/);
 assert.equal(tokenHash(first).length,64);assert.notEqual(tokenHash(first),first);
});
test('identifiers reject unsafe input',()=>{
 assert.equal(safeUuid('d6d7dbd9-9de8-4314-877b-b21549f2fbf8'),true);assert.equal(safeUuid('../../etc/passwd'),false);
 assert.equal(safeIdempotencyKey('pilot-create-space-001'),true);assert.equal(safeIdempotencyKey('short'),false);
});
