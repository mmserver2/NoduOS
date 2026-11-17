import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,createCipheriv} from 'node:crypto';
import {saveDeviceSecret,decryptDeviceSecret} from '../../apps/api/src/device-secrets.mjs';
test('existing encrypted device credentials remain readable, authenticated and non-overwritable',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'nodeos-vault-'));
 const oldKey=process.env.DEVICE_SECRET_KEY,oldDir=process.env.DEVICE_SECRET_DIR;
 const key=randomBytes(32);process.env.DEVICE_SECRET_KEY=key.toString('base64');process.env.DEVICE_SECRET_DIR=dir;
 try{
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  const data=Buffer.concat([cipher.update(JSON.stringify({username:'legacy',password:'secret'}),'utf8'),cipher.final()]);
  const value={v:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')};
  await writeFile(join(dir,'existing.json'),JSON.stringify(value));
  assert.deepEqual(await decryptDeviceSecret('existing'),{username:'legacy',password:'secret'});
  await saveDeviceSecret('new','camera','a@password');
  assert.equal((await decryptDeviceSecret('new')).password,'a@password');
  await assert.rejects(saveDeviceSecret('new','other','replacement'),{code:'EEXIST'});
  value.tag=randomBytes(16).toString('base64');await writeFile(join(dir,'existing.json'),JSON.stringify(value));
  await assert.rejects(decryptDeviceSecret('existing'),{code:'DEVICE_SECRET_STORE_UNAVAILABLE'});
 }finally{
  if(oldKey===undefined)delete process.env.DEVICE_SECRET_KEY;else process.env.DEVICE_SECRET_KEY=oldKey;
  if(oldDir===undefined)delete process.env.DEVICE_SECRET_DIR;else process.env.DEVICE_SECRET_DIR=oldDir;
  await rm(dir,{recursive:true,force:true});
 }
});
