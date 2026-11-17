import {requireCommunityManager} from '../../../modules/condo-management/community-manager.mjs';
export function communityOverviewHandler({withTenant,send,requireCapability}){
 return async(req,res,url,session,cid)=>{
  if(url.pathname!=='/v1/community/units-overview'||req.method!=='GET')return false;
  requireCommunityManager(session);requireCapability(session,'spaces.read');requireCapability(session,'people.read');
  const items=await withTenant(session,async c=>(await c.query(`WITH bindings AS (
   SELECT a.location_id,p.id,p.name,p.person_kind,p.unit_id FROM community.assignments a JOIN ops.people p ON p.id=a.person_id AND p.tenant_id=a.tenant_id AND p.context_id=a.context_id WHERE a.tenant_id=$1 AND a.context_id=$2 AND a.status='active' AND p.status='active' AND a.valid_from<=now() AND (a.valid_until IS NULL OR a.valid_until>now()) AND (p.valid_from IS NULL OR p.valid_from<=now()) AND (p.valid_until IS NULL OR p.valid_until>now())
   UNION SELECT p.unit_id,p.id,p.name,p.person_kind,p.unit_id FROM ops.people p WHERE p.tenant_id=$1 AND p.context_id=$2 AND p.unit_id IS NOT NULL AND p.status='active' AND (p.valid_from IS NULL OR p.valid_from<=now()) AND (p.valid_until IS NULL OR p.valid_until>now())
  ) SELECT s.id,s.name,s.status,coalesce(l.kind,'other') AS kind,l.parent_id,l.capacity,
   coalesce((SELECT jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'kind',b.person_kind,'primaryUnit',b.unit_id=s.id) ORDER BY b.name) FROM bindings b WHERE b.location_id=s.id),'[]'::jsonb) AS people
   FROM ops.spaces s LEFT JOIN community.locations l ON l.id=s.id AND l.tenant_id=s.tenant_id AND l.context_id=s.context_id WHERE s.tenant_id=$1 AND s.context_id=$2
   UNION ALL SELECT r.id,r.name,r.status,'room',NULL::uuid,NULL::integer,'[]'::jsonb FROM cowork.rooms r WHERE r.tenant_id=$1 AND r.context_id=$2 AND NOT EXISTS(SELECT 1 FROM ops.spaces s WHERE s.id=r.id)
   UNION ALL SELECT u.id,u.name,u.status,'unit',NULL::uuid,NULL::integer,'[]'::jsonb FROM flat.units u WHERE u.tenant_id=$1 AND u.context_id=$2 AND NOT EXISTS(SELECT 1 FROM ops.spaces s WHERE s.id=u.id) AND NOT EXISTS(SELECT 1 FROM cowork.rooms r WHERE r.id=u.id)
   ORDER BY name`,[session.tenantId,session.contextId])).rows);
  send(res,200,{items},cid);return true;
 };
}
