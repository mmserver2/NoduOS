import {isIP} from 'node:net';
import {networkRange,ipv4Number} from '../../../modules/condo-network/runtime.mjs';
import {transportAddress} from '../../../modules/condo-network/transport.mjs';

// Only probe a device through its own registered network; never fall back to a
// coincidentally identical address in the server's network.
export function monitoringTarget(row){
  if(isIP(row.ip_address)!==4||!row.remote_subnet)return null;
  const range=networkRange(row.remote_subnet),ip=ipv4Number(row.ip_address);
  if(!range||ip<=range.first||ip>=range.last)return null;
  if(row.routing_mode==='mapped'){
    try{return transportAddress(row,row.ip_address);}catch{return null;}
  }
  if(row.routing_mode&&row.routing_mode!=='legacy')return null;
  return row.ip_address;
}

// A single lost packet does not immediately mark the device offline.
export function nextMonitorState(previousFailures,reachable){
  if(reachable===null)return {failures:0,status:'warning'};
  if(reachable)return {failures:0,status:'online'};
  const failures=Math.min((previousFailures||0)+1,10);
  return {failures,status:failures>=2?'offline':'warning'};
}
