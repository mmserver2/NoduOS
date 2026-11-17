// Intelbras MIP 1000 IP protocol v2. Multi-byte fields use least-significant byte first.
const error=code=>{throw Object.assign(new Error(code),{code});};
import { createConnection, isIP } from 'node:net';
const integer=(x,max)=>Number.isInteger(x)&&x>=0&&x<=max;
export function encodeMipPacket({command,flag=1,source=1,destination=0,userId=0,password=0,mipId=1,muid=0,data=Buffer.alloc(0)}){
 if(![command,flag,source,destination,mipId].every(v=>integer(v,255))||!integer(userId,0xffffffff)||!integer(password,0xffffff)||!integer(muid,0xffffffff)||!Buffer.isBuffer(data)||data.length>1756)error('MIP_INVALID_PACKET');
 const packet=Buffer.alloc(24+data.length);packet[0]=0xa6;packet[1]=2;packet[2]=source;packet[3]=destination;packet[4]=command;packet[5]=flag;
 packet.writeUInt32LE(userId,6);packet.writeUIntLE(password,10,3);packet[13]=mipId;packet.writeUInt32LE(muid,14);packet.writeUInt16LE(data.length,18);data.copy(packet,22);
 let sum=0;for(const b of packet.subarray(0,-2))sum=(sum+b)&0xffff;packet.writeUInt16LE(sum,packet.length-2);return packet;
}
export function decodeMipPacket(packet){
 if(!Buffer.isBuffer(packet)||packet.length<24||(packet[0]&0xe0)!==0xa0||packet[1]!==2)error('MIP_INVALID_RESPONSE');
 const length=packet.readUInt16LE(18);if(length>1756||packet.length!==24+length)error('MIP_INVALID_LENGTH');
 let sum=0;for(const b of packet.subarray(0,-2))sum=(sum+b)&0xffff;if(sum!==packet.readUInt16LE(packet.length-2))error('MIP_CHECKSUM_ERROR');
 return {start:packet[0],source:packet[2],destination:packet[3],command:packet[4],flag:packet[5],data:packet.subarray(22,-2)};
}

function fixedAscii(value,length){
 if(typeof value!=='string'||!value.length||value.length>length||!/^[\x20-\x7e]+$/.test(value))error('MIP_INVALID_CREDENTIAL');
 const result=Buffer.alloc(length);result.write(value,'ascii');return result;
}
// One request per connection: never resend a physical command after a timeout.
export async function mipExchange({address,port=12356,packet,timeout=5000,connect=createConnection}){
 if(isIP(address)!==4||!integer(port,65535)||port===0||!Buffer.isBuffer(packet))error('MIP_INVALID_TARGET');
 return new Promise((resolve,reject)=>{
  const socket=connect({host:address,port});let data=Buffer.alloc(0),done=false;
  const finish=(err,value)=>{if(done)return;done=true;socket.destroy();err?reject(err):resolve(value);};
  socket.setTimeout(timeout,()=>finish(Object.assign(new Error('MIP_TIMEOUT'),{code:'MIP_TIMEOUT'})));
  socket.on('error',()=>finish(Object.assign(new Error('MIP_CONNECTION_ERROR'),{code:'MIP_CONNECTION_ERROR'})));
  socket.on('connect',()=>socket.write(packet));
  socket.on('data',chunk=>{
   data=Buffer.concat([data,chunk]);if(data.length>1780)return finish(Object.assign(new Error('MIP_RESPONSE_TOO_LARGE'),{code:'MIP_RESPONSE_TOO_LARGE'}));
   if(data.length<22)return;const expected=24+data.readUInt16LE(18);if(expected>1780)return finish(Object.assign(new Error('MIP_INVALID_LENGTH'),{code:'MIP_INVALID_LENGTH'}));
   if(data.length>=expected){try{const response=decodeMipPacket(data);if(response.start!==0xa4||response.command!==packet[4])error('MIP_UNEXPECTED_RESPONSE');finish(null,response);}catch(e){finish(e);}}
  });
  socket.on('end',()=>finish(Object.assign(new Error('MIP_INCOMPLETE_RESPONSE'),{code:'MIP_INCOMPLETE_RESPONSE'})));
 });
}
export async function loginMip(target,{username,password}){
 const data=Buffer.concat([fixedAscii(username,10),fixedAscii(password,6)]);
 const result=await mipExchange({...target,packet:encodeMipPacket({command:0x4a,mipId:0,data})});
 if(result.flag!==0x0a||result.data.length<5)error('MIP_LOGIN_FAILED');
 return {userId:result.data.readUInt32LE(0),accessLevel:result.data[4]};
}
export async function openMipOutput(target,{userId,password,deviceAddress,output}){
 if(!integer(userId,0xffffffff)||!integer(deviceAddress,26)||deviceAddress<1||!integer(output,8)||output<1||!/^[0-9]{1,6}$/.test(password))error('MIP_INVALID_OPEN_PARAMETERS');
 const numericPassword=Number(password);if(numericPassword>0xffffff)error('MIP_INVALID_CREDENTIAL');
 const data=Buffer.alloc(12);data.writeUInt32LE(userId,0);fixedAscii(password,6).copy(data,4);data[10]=deviceAddress;data[11]=output;
 const packet=encodeMipPacket({command:0x18,flag:1,mipId:0,userId,password:numericPassword,data});
 const result=await mipExchange({...target,packet});return result.flag===0x0a?'accepted':'rejected';
}
