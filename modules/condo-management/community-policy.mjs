// Pure policy decision over authoritative, tenant-scoped records loaded by the
// server. Never populate these inputs from a browser request without verifying
// them against the database. Missing or malformed data always denies access.
const ACTIONS=new Set(['enter','remote_open','invite','reserve']);
const DENIED=Object.freeze({allowed:false,reason:'not_authorized'});
// PostgreSQL returns Date objects; preserve milliseconds rather than parsing
// Date.toString(). Browser-supplied times must explicitly specify a timezone.
export const communityInstant=value=>{
 if(value instanceof Date){const n=value.getTime();return Number.isFinite(n)?n:null;}
 if(typeof value!=='string')return null;
 const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/i.exec(value);
 if(!m)return null;
 const [,year,month,day,hour,minute,second,zone]=m;
 const y=Number(year),mo=Number(month),d=Number(day),h=Number(hour),mi=Number(minute),s=Number(second);
 if(y<1000||mo<1||mo>12||d<1||d>new Date(Date.UTC(y,mo,0)).getUTCDate()||h>23||mi>59||s>59)return null;
 if(zone.toUpperCase()!=='Z'&&(Number(zone.slice(1,3))>23||Number(zone.slice(4,6))>59))return null;
 const n=Date.parse(value);return Number.isFinite(n)?n:null;
};
const instant=communityInstant;
const within=(now,start,end)=>{
 const s=start==null?null:instant(start),e=end==null?null:instant(end);
 return (start==null||s!==null&&s<=now)&&(end==null||e!==null&&now<e)&&(s===null||e===null||s<e);
};
const same=(record,tenantId,contextId)=>record&&record.tenantId===tenantId&&record.contextId===contextId;

export function communityDecision({tenantId,contextId,person,resource,action,bindings,policies,at,relatedSpaceId}){
 const now=instant(at);
 if(!tenantId||!contextId||!same(person,tenantId,contextId)||person.status!=='active'||!same(resource,tenantId,contextId)||resource.status!=='active'||!ACTIONS.has(action)||now===null||!Array.isArray(bindings)||!Array.isArray(policies)||(action==='invite'&&!relatedSpaceId))return DENIED;
 const active=bindings.filter(b=>same(b,tenantId,contextId)&&b.personId===person.id&&b.status==='active'&&within(now,b.validFrom,b.validUntil));
 const matches=policies.filter(p=>same(p,tenantId,contextId)&&p.status==='active'&&p.resourceId===resource.id&&p.action===action&&(!p.personId||p.personId===person.id)&&(!(Array.isArray(person.actionsConfigured)&&person.actionsConfigured.includes(action))||p.effect==='deny'||p.personId===person.id)&&within(now,p.validFrom,p.validUntil)&&active.some(b=>b.roleId===p.roleId&&(!p.bindingSpaceId||b.spaceId===p.bindingSpaceId)&&(!relatedSpaceId||b.spaceId===relatedSpaceId)&&(action!=='invite'||b.canInvite===true)));
 if(matches.some(p=>p.effect==='deny'))return Object.freeze({allowed:false,reason:'explicit_deny'});
 if(matches.some(p=>p.effect==='allow'))return Object.freeze({allowed:true,reason:'policy_allow'});
 return DENIED;
}

// Authorization must remain valid throughout a visit/reservation, not only at
// its beginning and end. Re-evaluate whenever a grant or denial changes state.
export function communityDecisionForWindow(input,start,end){
 const s=instant(start),e=instant(end);
 if(s===null||e===null||s>=e||!Array.isArray(input?.bindings)||!Array.isArray(input?.policies))return DENIED;
 const points=new Set([s,e-1]);
 for(const row of [...input.bindings,...input.policies])for(const value of [row?.validFrom,row?.validUntil]){
  if(value==null)continue;
  const t=instant(value);if(t===null)return DENIED;
  if(t>s&&t<e)points.add(t);
 }
 for(const point of points){
  const result=communityDecision({...input,at:new Date(point).toISOString()});
  if(!result.allowed)return result;
 }
 return Object.freeze({allowed:true,reason:'policy_allow'});
}

// Half-open intervals allow adjacent reservations; the database must enforce
// concurrency independently of this calculation.
export function reservationInterval({start,end,people,capacity}){
 const s=instant(start),e=instant(end);
 if(s===null||e===null||e<=s||!Number.isSafeInteger(people)||people<1||people>100000||(capacity!==null&&(!Number.isSafeInteger(capacity)||capacity<1||people>capacity)))return null;
 return Object.freeze({start:new Date(s).toISOString(),end:new Date(e).toISOString(),people});
}
export function intervalsOverlap(a,b){
 const as=instant(a?.start),ae=instant(a?.end),bs=instant(b?.start),be=instant(b?.end);
 if([as,ae,bs,be].some(x=>x===null)||as>=ae||bs>=be)throw new Error('Invalid interval');
 return as<be&&bs<ae;
}
