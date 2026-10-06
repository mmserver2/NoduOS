import { readdirSync, readFileSync } from "node:fs";

const directory = new URL("../../../modules/", import.meta.url);
const registry = new Map();
for (const entry of readdirSync(directory, {withFileTypes:true})) {
  if (!entry.isDirectory() || !entry.name.startsWith("condo-")) continue;
  const manifest = JSON.parse(readFileSync(new URL(`${entry.name}/module.json`,directory),"utf8"));
  if (!/^condo\.[a-z]+$/.test(manifest.id) || registry.has(manifest.id) ||
      !Array.isArray(manifest.owns) || !manifest.owns.length ||
      ![manifest.route,...manifest.owns].every(value=>typeof value==="string" && /^[a-z][a-z0-9-]{1,39}$/.test(value))) {
    throw new Error("Invalid commercial module manifest");
  }
  // The existing UI route is a compatibility resource, not a new domain owner.
  registry.set(manifest.id, new Set([manifest.route,...manifest.owns]));
}
export const commercialModules = Object.freeze([...registry.keys()]);
export function requireModuleResource(moduleId, resource) {
  if (!registry.get(moduleId)?.has(resource)) {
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
