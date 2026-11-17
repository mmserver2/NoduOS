import {createConnection} from 'node:net';
import {encodeMipPacket,decodeMipPacket} from '/opt/noduos/current/apps/api/src/mip1000-protocol.mjs';
export async function readMip(target,creds,previous=0){let identity={userId:0};
 const socket=createConnection({host:target.address,port:target.port});let buffer=Buffer.alloc(0),pending=null;
 socket.on('error',e=>pending?.reject(e));socket.on('close',()=>pending?.reject(Error('MIP_CLOSED')));
 socket.on('data',chunk=>{buffer=Buffer.concat([buffer,chunk]);while(buffer.length>=24&&buffer.length>=24+buffer.readUInt16LE(18)){const n=24+buffer.readUInt16LE(18),f=buffer.subarray(0,n);buffer=buffer.subarray(n);if(!pending)continue;try{decodeMipPacket(f);}catch(e){pending.reject(e);socket.destroy();return;}const p=pending;pending=null;clearTimeout(p.timer);if(f[4]!==p.command){p.reject(Error('UNEXPECTED_'+f[4]+'_'+f[5]));continue;}p.resolve({flag:f[5],data:f.subarray(22,-2)});}});
 const exchange=packet=>new Promise((resolve,reject)=>{pending={resolve,reject,command:packet[4],timer:setTimeout(()=>{socket.destroy();reject(Error('timeout'));},5000)};socket.write(packet);});
 try {
 const auth=Buffer.alloc(16);auth.write(creds.username,0,10,'ascii');auth.write(creds.password,10,6,'ascii');
 const logged=await exchange(encodeMipPacket({command:0x4a,mipId:0,data:auth}));if(logged.flag!==10)throw Error('AUTH_FAILED');identity.userId=logged.data.readUInt32LE();
 const read=async(command,flag=1,id)=>{const data=id===undefined?Buffer.alloc(0):Buffer.alloc(4);if(id!==undefined)data.writeUInt32LE(id);const r=await exchange(encodeMipPacket({command,flag,mipId:0,userId:identity.userId,password:Number(creds.password),data}));if(r.flag!==10)throw Error('READ_REJECTED_'+command+'_'+r.flag);return r.data;};
 const sync=await read(0x17);const last=sync.readUInt32LE(0),count=sync.readUInt32LE(8);
 
 const result={last,devices:[],events:[]};
 for(let id=1;id<=Math.min(count,26);id++){const b=await read(4,9,id);result.devices.push({id,bytes:b.toString('base64')});}
 for(let id=Math.max(1,previous>last?last-99:previous?previous+1:last-99);id<=Math.min(last,(previous&&previous<=last?previous:last-99)+100);id++){const b=await read(5,9,id);result.events.push({id,bytes:b.toString('base64')});}

return result;}finally{if(pending)clearTimeout(pending.timer);socket.destroy();}}
