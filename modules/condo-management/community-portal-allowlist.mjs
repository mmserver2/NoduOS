// Route admission is not authorization: each handler still verifies the
// resident session, its context, ownership and applicable entitlements.
const readPaths=new Set(['/v1/community/me/options','/v1/community/me/bindings','/v1/community/me/reservations','/v1/community/me/visits','/v1/portal/openings']);
const createPaths=new Set(['/v1/community/me/reservations','/v1/community/me/visits']);
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const cancellation=new RegExp(`^/v1/community/me/visits/${uuid}/cancel$`,'i');
const withdrawal=new RegExp(`^/v1/community/me/reservations/${uuid}/withdraw$`,'i');
const opening=new RegExp(`^/v1/portal/openings/${uuid}/(?:preview|activate)$`,'i');
export function allowsCommunityPortalRequest(method,path){
 if(method==='GET')return readPaths.has(path);
 if(method==='POST')return createPaths.has(path)||cancellation.test(path)||withdrawal.test(path)||opening.test(path);
 return false;
}
