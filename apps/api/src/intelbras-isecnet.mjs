// SDK 1.0.1: IsecNet V1 framing. No socket, receiver or physical operation is enabled here.
export function isecChecksum(bytes){return bytes.reduce((value,byte)=>value^byte,0xff);}
export function decodeIsecFrame(input){
 const bytes=Buffer.from(input),length=bytes[0];
 if(!length||length>201||bytes.length!==length+2)throw Error('ISEC_INVALID_LENGTH');
 if(isecChecksum(bytes)!==0)throw Error('ISEC_INVALID_CHECKSUM');
 return {command:bytes[1],data:bytes.subarray(2,-1)};
}
export function smartStatusRequest(password){
 if(typeof password!=='string'||!/^\d{4}(?:\d{2})?$/.test(password))throw Error('ISEC_USER_PASSWORD_REQUIRED');
 const data=Buffer.concat([Buffer.from('!'+password,'ascii'),Buffer.from([0x5d,0x21])]);
 const frame=Buffer.concat([Buffer.from([data.length+1,0xe9]),data]);
 return Buffer.concat([frame,Buffer.from([isecChecksum(frame)])]);
}
const zones=bytes=>Array.from({length:bytes.length*8},(_,i)=>i+1).filter(i=>bytes[(i-1)>>3]&(1<<((i-1)%8)));
export function decodeSmartStatus(input){
 const {command,data}=decodeIsecFrame(input);
 if(command!==0xe9)throw Error('ISEC_UNEXPECTED_COMMAND');
 if(data.length===1){if(data[0]===0xfe)throw Error('ISEC_STATUS_MISSING');throw Object.assign(Error('ISEC_NACK'),{responseCode:data[0]});}
 // SDK 4/3.3 says 134 bytes, while 4/4.1-5.5 says 130 for the same 5D map.
 // Both documented lengths share the first 130 fields. Other lengths/models are rejected.
 if(![130,134].includes(data.length)||data[18]!==0x34)throw Error('ISEC_MODEL_OR_STATUS_LENGTH_MISMATCH');
 return {model:'AMT 2018 E SMART',modelCode:data[18],firmwareByte:data[19],partitioned:data[20]!==0,
  partitions:{A:Boolean(data[21]&1),B:Boolean(data[21]&2)},
  openZones:zones(data.subarray(0,6)),violatedZones:zones(data.subarray(6,12)),bypassedZones:zones(data.subarray(12,18)),
  power:{mainsFailure:Boolean(data[28]&1),lowBattery:Boolean(data[28]&2),batteryMissing:Boolean(data[28]&4),batteryShortCircuit:Boolean(data[28]&8),auxiliaryOverload:Boolean(data[28]&16)},
  enabledZones:zones(data.subarray(38,44)),partitionAZones:zones(data.subarray(44,50)),partitionBZones:zones(data.subarray(50,56)),
  siren:Boolean(data[37]&4),pgm:{1:Boolean(data[37]&64),2:Boolean(data[37]&32)},
  rawStatus:{general:data[22],busProblems:data[29],battery:data[30],keypadTamper:data[31],systemProblems:data[32]},
  configurationChanged:false};
}
export function isecStreamDecoder(){
 let pending=Buffer.alloc(0);
 return chunk=>{
  pending=Buffer.concat([pending,chunk]);const frames=[];
  while(pending.length){const size=pending[0];if(!size||size>201){pending=Buffer.alloc(0);throw Error('ISEC_INVALID_LENGTH');}if(pending.length<size+2)break;
   const frame=pending.subarray(0,size+2);try{decodeIsecFrame(frame);}catch(error){pending=Buffer.alloc(0);throw error;}
   frames.push(Buffer.from(frame));pending=pending.subarray(size+2);
  }
  return frames;
 };
}
