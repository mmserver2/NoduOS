import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProvision,mapHierarchyError} from '../../apps/api/src/hierarchy.mjs';
test('provision validates bounded explicit fields and module whitelist',()=>{
 assert.deepEqual(validateProvision({name:' Beedo ',organizationType:'coworking',modules:['condo.management']},['condo.management']),{name:'Beedo',organizationType:'coworking',modules:['condo.management'],primaryColor:null});
 for(const input of [{name:'x',modules:[]},{name:'Valid',modules:['wrong']},{name:'Valid',modules:['condo.management','condo.management']},{name:'Valid',modules:[],primaryColor:'url(evil)'},{name:'Valid',modules:[],organizationType:'master'}])assert.throws(()=>validateProvision(input,['condo.management']),{status:400});
});
test('database policy errors expose safe stable API codes',()=>{assert.equal(mapHierarchyError({code:'42501'}).status,403);assert.equal(mapHierarchyError({code:'40001'}).status,409);assert.equal(mapHierarchyError({code:'23514'}).status,400);});
