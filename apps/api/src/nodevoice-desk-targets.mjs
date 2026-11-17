// Never give a portaria the dial codes of another context.
export function deskTargets(desk,routes){
 if(!desk?.tenantId||!desk?.contextId||!Array.isArray(routes))return [];
 const all=new Map();
 for(const route of routes){
  if(!route?.enabled||typeof route.extension!=='string'||!/^\d{1,6}$/.test(route.extension))continue;
  all.set(route.extension,(all.get(route.extension)||0)+1);
 }
 return routes.filter(r=>r?.enabled&&r.tenantId===desk.tenantId&&r.contextId===desk.contextId&&all.get(r.extension)===1)
  .map(r=>r.extension).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
}
