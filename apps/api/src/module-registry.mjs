import { readdirSync, readFileSync } from "node:fs";
import {buildModuleRegistry,moduleDependencyClosure,validateModuleSelection} from './module-manifests.mjs';

const directory = new URL("../../../modules/", import.meta.url);
const manifests = [];
for (const entry of readdirSync(directory, {withFileTypes:true})) {
  if (!entry.isDirectory() || !entry.name.startsWith("condo-")) continue;
  const manifest = JSON.parse(readFileSync(new URL(`${entry.name}/module.json`,directory),"utf8"));
  manifests.push(manifest);
}
const registry=buildModuleRegistry(manifests);
export const requiredModules=(ids)=>moduleDependencyClosure(registry,ids);
export const requireModuleSelection=(ids)=>validateModuleSelection(registry,ids);
export const commercialModules = Object.freeze([...registry.keys()]);
export function requireModuleResource(moduleId, resource) {
  if (!registry.get(moduleId)?.resources.includes(resource)) {
    throw Object.assign(new Error("Recurso não pertence ao módulo solicitado"),{status:404,code:"MODULE_RESOURCE_NOT_FOUND"});
  }
}
const reserved = new Set(["id","status","tenant_id","context_id","module_id","resource","created_by","created_at","updated_at","constructor","prototype","__proto__"]);
const sensitive = /password|passwd|secret|token|private_key|biometric|face_image/i;
export function protectedModuleField(key) { return reserved.has(key) || sensitive.test(key); }
export function publicModuleRecord(row) {
  const data = Object.fromEntries(Object.entries(row.data || {}).filter(([key])=>!protectedModuleField(key)));
  return {...data,id:row.id,status:row.status,created_at:row.created_at,...(row.updated_at ? {updated_at:row.updated_at} : {})};
}
