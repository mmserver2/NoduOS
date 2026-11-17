const stamp=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function encodeAccessCursor(row){
 return Buffer.from(JSON.stringify([row.cursor_time,row.event_key,row.device_id,row.source])).toString('base64url');
}
export function decodeAccessCursor(value){
 if(typeof value!=='string'||value.length>1024||!/^[A-Za-z0-9_-]+$/.test(value))throw new Error('INVALID_ACCESS_CURSOR');
 let v;try{v=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));}catch{throw new Error('INVALID_ACCESS_CURSOR');}
 if(!Array.isArray(v)||v.length!==4||typeof v[0]!=='string'||!stamp.test(v[0])||!Number.isFinite(Date.parse(v[0]))||new Date(v[0]).toISOString().slice(0,19)!==v[0].slice(0,19)||typeof v[1]!=='string'||v[1].length<1||v[1].length>250||typeof v[2]!=='string'||!uuid.test(v[2])||!['intelbras','hikvision'].includes(v[3]))throw new Error('INVALID_ACCESS_CURSOR');
 return v;
}
