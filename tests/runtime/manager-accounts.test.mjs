import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProvision} from '../../apps/api/src/hierarchy.mjs';
const modules=['condo.management','condo.network'];
const valid={name:'Parceiro Norte',primaryColor:null,organizationType:null,modules,managerName:'Gestora Norte',managerEmail:'GESTORA@EXAMPLE.COM',managerTemporaryPassword:'Password-Temporaria-123'};
test('provision requires an independent manager identity and strong temporary password',()=>{
 const output=validateProvision(valid,modules);
 assert.equal(output.managerEmail,'gestora@example.com');
 assert.equal(output.managerTemporaryPassword,valid.managerTemporaryPassword);
 for(const patch of [{managerName:'x'},{managerEmail:'invalid'},{managerTemporaryPassword:'curta'},{managerTemporaryPassword:'x'.repeat(129)}])assert.throws(()=>validateProvision({...valid,...patch},modules),{code:'VALIDATION_ERROR'});
});
test('provision command can omit the temporary password before idempotency persistence',()=>{
 const {managerTemporaryPassword,...command}=validateProvision(valid,modules);
 assert.equal('managerTemporaryPassword' in command,false);
 assert.equal(command.managerEmail,'gestora@example.com');
});
