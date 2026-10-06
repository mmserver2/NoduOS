import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProvision,mapHierarchyError} from '../../apps/api/src/hierarchy.mjs';
const manager={managerName:'Gestora Beedo',managerEmail:'gestora@beedo.example',managerTemporaryPassword:'Senha-temporaria-123'};
test('provision validates bounded explicit fields, manager identity and module whitelist',()=>{
 assert.deepEqual(validateProvision({name:' Beedo ',organizationType:'coworking',modules:['condo.management'],...manager},['condo.management']),{name:'Beedo',organizationType:'coworking',modules:['condo.management'],primaryColor:null,secondaryColor:null,logoUrl:null,...manager});
 for(const input of [{name:'x',modules:[]},{name:'Valid',modules:['wrong']},{name:'Valid',modules:['condo.management','condo.management']},{name:'Valid',modules:[],primaryColor:'url(evil)'},{name:'Valid',modules:[],secondaryColor:'blue'},{name:'Valid',modules:[],logoUrl:'http://unsafe.example/logo.svg'},{name:'Valid',modules:[],organizationType:'master'},{name:'Valid',modules:[],managerEmail:'not-email'},{name:'Valid',modules:[],managerTemporaryPassword:'small'}])assert.throws(()=>validateProvision({...manager,...input},['condo.management']),{status:400});
});
test('database policy errors expose safe stable API codes',()=>{assert.equal(mapHierarchyError({code:'42501'}).status,403);assert.equal(mapHierarchyError({code:'40001'}).status,409);assert.equal(mapHierarchyError({code:'23514'}).status,400);assert.equal(mapHierarchyError({code:'23505'}).status,409);});
