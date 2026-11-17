import net from 'node:net';
import crypto from 'node:crypto';
import { query, closePool } from './db.mjs';
import { isecStreamDecoder } from './intelbras-isecnet.mjs';

const host=(process.env.NODUOS_ALARM_RECEIVER_HOST||'10.66.0.1').trim();
const port=Number(process.env.NODUOS_ALARM_RECEIVER_PORT||9009);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('invalid NODUOS_ALARM_RECEIVER_PORT');
const log=(event,fields={})=>console.log(JSON.stringify({at:new Date().toISOString(),service:'intelbras-alarm-receiver',event,...fields}));
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');

async function candidates(source){
 const result=await query('SELECT * FROM core.get_alarm_receiver_candidates($1::inet)',[source]);
 return result.rows;
}
async function observe(deviceId,source,state,payload,details={}){
 const result=await query('SELECT core.record_alarm_receiver_observation($1,$2::inet,$3,$4,$5::jsonb) AS accepted',[deviceId,source,state,payload?sha(payload):null,JSON.stringify(details)]);
 return Boolean(result.rows[0]?.accepted);
}

const server=net.createServer(socket=>{
 const source=socket.remoteAddress?.replace(/^::ffff:/,'')||'';
 let selected=null,decoder=null,opened=false;
 socket.setTimeout(70000);
 socket.setNoDelay(true);
 socket.on('data',async chunk=>{
  try{
   if(!opened){
    const rows=await candidates(source);
    if(rows.length!==1){log('connection_rejected',{source,reason:rows.length?'ambiguous_source':'unconfigured_source'});socket.destroy();return;}
    selected=rows[0];decoder=isecStreamDecoder();opened=true;
    await observe(selected.device_id,source,'connected',null,{model:selected.expected_model,account:selected.receiver_account});
    log('connection_open',{source,deviceId:selected.device_id});
   }
   const frames=decoder(chunk);
   for(const frame of frames){await observe(selected.device_id,source,'frame',frame,{length:frame.length,command:frame[1]});}
  }catch(error){
   if(selected)await observe(selected.device_id,source,'protocol_error',null,{reason:error?.message||'ISEC_PROTOCOL_ERROR'}).catch(()=>undefined);
   log('protocol_error',{source,code:error?.message||'ISEC_PROTOCOL_ERROR'});socket.destroy();
  }
 });
 socket.on('timeout',()=>{log('connection_timeout',{source});socket.destroy();});
 socket.on('close',()=>{if(selected&&opened)void observe(selected.device_id,source,'closed',null,{}).catch(()=>undefined);});
 socket.on('error',error=>log('socket_error',{source,code:error.code||'SOCKET_ERROR'}));
});
server.on('error',error=>{log('listener_error',{code:error.code||'LISTENER_ERROR',message:error.message});process.exitCode=1;});
server.listen({host,port,exclusive:true},()=>log('listening',{host,port}));
async function shutdown(){server.close();await closePool();}
process.on('SIGTERM',()=>void shutdown());process.on('SIGINT',()=>void shutdown());
