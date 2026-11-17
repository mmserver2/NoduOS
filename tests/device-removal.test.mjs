import test from 'node:test';
import assert from 'node:assert/strict';
import {removeDeviceRecord} from '../apps/api/src/device-removal.mjs';

const scope={tenantId:'tenant',contextId:'context'};
function clientFor({personAccess=false,points=[]}={}){
 const queries=[];
 return {queries,async query(sql,args){queries.push({sql,args});
  if(sql.startsWith('SELECT * FROM ops.devices'))return {rows:[{id:'device',kind:'camera'}],rowCount:1};
  if(sql.startsWith('SELECT 1 FROM ops.person_device_access'))return {rows:personAccess?[{id:1}]:[],rowCount:personAccess?1:0};
  if(sql.startsWith('SELECT id FROM community.access_points'))return {rows:points.map(id=>({id})),rowCount:points.length};
  return {rows:[],rowCount:0};
 }};
}

test('camera deletion revokes remote opening before removing a referenced device',async()=>{
 const client=clientFor({points:['point-1']});let mediaCalled=false;
 await removeDeviceRecord(client,scope,'device',async()=>{mediaCalled=true;});
 assert.equal(mediaCalled,true);
 const sql=client.queries.map(item=>item.sql);
 const disabled=sql.findIndex(item=>item.startsWith('UPDATE community.person_opening_permissions'));
 const detached=sql.findIndex(item=>item.startsWith('UPDATE community.access_points'));
 const deleted=sql.findIndex(item=>item.startsWith('DELETE FROM ops.devices'));
 assert.ok(disabled>0&&detached>disabled&&deleted>detached);
 assert.match(sql[detached],/opening_enabled=false/);
 assert.match(sql[detached],/camera_device_id=CASE WHEN camera_device_id=\$1 THEN NULL/);
});

test('facial with unconfirmed credentials is not deleted',async()=>{
 const client=clientFor({personAccess:true,points:['point-1']});
 await assert.rejects(removeDeviceRecord(client,scope,'device'),{code:'DEVICE_FACIAL_ACCESS_PENDING'});
 assert.equal(client.queries.some(item=>item.sql.startsWith('UPDATE community.access_points')),false);
 assert.equal(client.queries.some(item=>item.sql.startsWith('DELETE FROM ops.devices')),false);
});

test('unreferenced device is removed without changing access points',async()=>{
 const client=clientFor();await removeDeviceRecord(client,scope,'device');
 assert.equal(client.queries.some(item=>item.sql.startsWith('UPDATE community.access_points')),false);
 assert.equal(client.queries.some(item=>item.sql.startsWith('DELETE FROM ops.devices')),true);
});
