// Parse only fields required for access history; discard credentials and biometric data.
export function parseIntelbrasAccessRecords(text){
 if(typeof text!=='string'||text.length>262144)throw new Error('INVALID_DEVICE_RESPONSE');
 const rows=new Map();let found=null;
 const allow=new Set(['RecNo','CreateTime','CreateTimeRealUTC','UserID','CardName','Method','Status','Door','Type','ReaderID','ErrorCode']);
 for(const line of text.split(/\r?\n/)){
  const count=line.match(/^found=(\d+)$/);if(count){found=Number(count[1]);continue;}
  const m=line.match(/^records\[(\d+)\]\.([A-Za-z]+)=(.*)$/);if(!m||!allow.has(m[2]))continue;
  const i=Number(m[1]);if(i>999)throw new Error('INVALID_DEVICE_RESPONSE');
  if(!rows.has(i))rows.set(i,Object.create(null));rows.get(i)[m[2]]=m[3].slice(0,160);
 }
 if(found===null||found!==rows.size)throw new Error('INCOMPLETE_DEVICE_RESPONSE');
 return [...rows.values()].map(r=>{
  if(!/^\d+$/.test(r.RecNo||'')||!/^\d+$/.test(r.Method||'')||!/^\d+$/.test(r.CreateTime||''))throw new Error('INVALID_ACCESS_RECORD');
  const epoch=Number(r.CreateTime);if(!Number.isSafeInteger(epoch)||epoch<946684800||epoch>4102444800)throw new Error('INVALID_ACCESS_TIME');
  const status=r.Status===undefined?'success':r.Status==='1'?'success':r.Status==='0'?'denied':'unknown';
  return {recordId:r.RecNo,occurredAt:new Date(epoch*1000).toISOString(),userId:r.UserID||null,personName:r.CardName||null,method:Number(r.Method),status,door:/^\d+$/.test(r.Door||'')?Number(r.Door):null,direction:['Entry','Exit'].includes(r.Type)?r.Type:null,readerId:r.ReaderID||null,failureCode:status==='denied'&&/^\d+$/.test(r.ErrorCode||'')&&Number(r.ErrorCode)<=2147483647?Number(r.ErrorCode):null};
 });
}
