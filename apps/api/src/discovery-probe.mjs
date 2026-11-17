import net from 'node:net';
export const DISCOVERY_PORTS=Object.freeze([80,443,554,8000,8080,8888,8728,8729,37777,34567,8899,9000,9009,12356]);
export const DISCOVERY_CONCURRENCY=24;
export function tcpOpen(host,port,timeout=450){return new Promise(resolve=>{const socket=net.createConnection({host,port});let done=false;const finish=value=>{if(done)return;done=true;socket.destroy();resolve(value);};socket.setTimeout(timeout);socket.once('connect',()=>finish(true));socket.once('timeout',()=>finish(false));socket.once('error',()=>finish(false));});}
export async function probeDiscoveryPorts(host,probe=tcpOpen){const states=await Promise.all(DISCOVERY_PORTS.map(async port=>[port,await probe(host,port,1200)]));return states.filter(([,open])=>open).map(([port])=>port);}

export function fallbackDiscoveryProfile(ports,{scheme=null,port=null}={}){
 const camera=ports.includes(554),alarm=!camera&&ports.includes(9009),mip=!camera&&!alarm&&ports.includes(12356);
 return {vendor:'unknown',kind:camera?'camera':alarm?'alarm':mip?'access-control':'network',protocol:camera?'rtsp':mip?'intelbras-mip1000':null,confidence:'low',scheme:mip?'tcp':alarm?null:scheme,port:alarm?9009:mip?12356:port??ports[0]??null};
}
