import test from "node:test";
import assert from "node:assert/strict";
import { commercialModules, requireModuleResource, publicModuleRecord, protectedModuleField } from "../../apps/api/src/module-registry.mjs";

test("registered modules and legacy UI resources remain usable",()=>{
  assert.equal(commercialModules.length,18);
  requireModuleResource("condo.access","access-control");
  requireModuleResource("condo.access","credentials");
  requireModuleResource("condo.finance","financial");
  requireModuleResource("condo.support","tickets");
});
test("unknown and foreign resources are denied",()=>{
  for(const [module,resource] of [["condo.access","charges"],["condo.finance","credentials"],["condo.devices","anything"],["condo.unknown","devices"]]) {
    assert.throws(()=>requireModuleResource(module,resource),{status:404,code:"MODULE_RESOURCE_NOT_FOUND"});
  }
});
test("caller data cannot override trusted metadata or return raw sensitive fields",()=>{
  const row={id:"trusted-id",status:"pending",created_at:"now",data:{id:"fake-id",status:"active",tenant_id:"other",password:"not-a-real-secret",access_token:"not-a-real-token",name:"Visible"}};
  assert.deepEqual(publicModuleRecord(row),{id:"trusted-id",status:"pending",created_at:"now",name:"Visible"});
  assert.equal(row.data.id,"fake-id","historical stored data is not modified");
});
test("reserved and raw-sensitive fields require dedicated contracts",()=>{
  for(const field of ["id","status","context_id","created_by","password","private_key","refresh_token","face_image","constructor"]) assert.equal(protectedModuleField(field),true);
  for(const field of ["name","location","kind","scheduled_at","amount"]) assert.equal(protectedModuleField(field),false);
});
