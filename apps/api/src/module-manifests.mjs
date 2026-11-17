const moduleId = /^condo\.[a-z]+$/;
const resourceId = /^[a-z][a-z0-9-]{1,39}$/;

export function buildModuleRegistry(manifests) {
  const registry = new Map();
  const resources = new Map();
  for (const manifest of manifests) {
    if (!manifest || !moduleId.test(manifest.id) || registry.has(manifest.id) ||
        !resourceId.test(manifest.route) || !Array.isArray(manifest.owns) || !manifest.owns.length ||
        manifest.owns.some(value => typeof value !== 'string' || !resourceId.test(value)) ||
        new Set(manifest.owns).size !== manifest.owns.length || !Array.isArray(manifest.dependencies) ||
        manifest.dependencies.some(value => typeof value !== 'string' || !moduleId.test(value)) ||
        new Set(manifest.dependencies).size !== manifest.dependencies.length) {
      throw new Error('Invalid commercial module manifest');
    }
    const owned = new Set([manifest.route,...manifest.owns]);
    for (const resource of owned) {
      if (resources.has(resource)) throw new Error(`Module resource ownership collision: ${resource}`);
      resources.set(resource,manifest.id);
    }
    registry.set(manifest.id,Object.freeze({
      id:manifest.id, resources:Object.freeze([...owned]), dependencies:Object.freeze([...manifest.dependencies])
    }));
  }
  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (!registry.has(id)) throw new Error(`Unknown module dependency: ${id}`);
    if (visiting.has(id)) throw new Error(`Cyclic module dependency: ${id}`);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of registry.get(id).dependencies) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of registry.keys()) visit(id);
  return registry;
}

export function moduleDependencyClosure(registry,ids) {
  const result=new Set();
  function add(id) {
    const manifest=registry.get(id);
    if (!manifest) throw Object.assign(new Error('Módulo não reconhecido'),{status:400,code:'MODULE_UNKNOWN'});
    if (result.has(id)) return;
    result.add(id);
    for (const dependency of manifest.dependencies) add(dependency);
  }
  for (const id of ids) add(id);
  return [...result];
}

export function validateModuleSelection(registry,ids) {
  if (!Array.isArray(ids) || new Set(ids).size!==ids.length) {
    throw Object.assign(new Error('Seleção de módulos inválida'),{status:400,code:'MODULE_SELECTION_INVALID'});
  }
  const selected=new Set(ids);
  const missing=moduleDependencyClosure(registry,ids).filter(id=>!selected.has(id));
  if (missing.length) throw Object.assign(new Error(`Módulos necessários: ${missing.join(', ')}`),{
    status:400,code:'MODULE_DEPENDENCY_REQUIRED'
  });
}
