import pg from 'pg';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {monitoringTarget,nextMonitorState} from '../apps/api/src/device-monitor-core.mjs';

const run=promisify(execFile);
const pool=new pg.Pool({user:'postgres',database:'noduos',host:'/var/run/postgresql',max:4,application_name:'noduos-device-monitor'});
const dry=process.argv.includes('--dry-run'),once=process.argv.includes('--once');
let stopping=false;
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stopping=true;});

async function probe(address){
 if(!address)return null;
 try{await run('/usr/bin/ping',['-n','-c','1','-W','2',address],{timeout:3500,maxBuffer:4096});return true;}
 catch(error){return error.code===1||error.killed?false:null;}
}

async function check(row){
 const target=monitoringTarget(row),reachable=await probe(target);
 if(dry)return reachable;
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const locked=await client.query('SELECT id FROM ops.devices WHERE id=$1 AND tenant_id=$2 AND context_id=$3 AND ip_address=$4::inet FOR UPDATE',[row.id,row.tenant_id,row.context_id,row.ip_address]);
  if(!locked.rowCount){await client.query('ROLLBACK');return null;}
  const previous=await client.query('SELECT failures FROM ops.device_monitor_state WHERE device_id=$1',[row.id]);
  const next=nextMonitorState(previous.rows[0]?.failures,reachable);
  await client.query('INSERT INTO ops.device_monitor_state(device_id,tenant_id,context_id,checked_at,failures,result) VALUES ($1,$2,$3,now(),$4,$5) ON CONFLICT(device_id) DO UPDATE SET checked_at=EXCLUDED.checked_at,failures=EXCLUDED.failures,result=EXCLUDED.result',[row.id,row.tenant_id,row.context_id,next.failures,reachable===null?'unknown':reachable?'reachable':'no_response']);
  await client.query('UPDATE ops.devices SET status=$1,updated_at=CASE WHEN status<>$1 THEN now() ELSE updated_at END WHERE id=$2 AND tenant_id=$3 AND context_id=$4',[next.status,row.id,row.tenant_id,row.context_id]);
  await client.query('COMMIT');return reachable;
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
}

async function cycle(){
 const data=await pool.query(`SELECT d.id,d.tenant_id,d.context_id,host(d.ip_address) AS ip_address,t.remote_subnet,t.virtual_subnet,t.routing_mode,t.client_tunnel_address
 FROM ops.devices d LEFT JOIN LATERAL (SELECT remote_subnet,virtual_subnet,routing_mode,client_tunnel_address FROM ops.network_tunnels
 WHERE tenant_id=d.tenant_id AND context_id=d.context_id AND condominium_id=d.condominium_id ORDER BY created_at DESC LIMIT 1) t ON true
 WHERE d.ip_address IS NOT NULL AND d.condominium_id IS NOT NULL ORDER BY d.id`);
 let index=0,responding=0,noResponse=0,unknown=0,errors=0;
 await Promise.all(Array.from({length:Math.min(16,data.rows.length)},async()=>{while(index<data.rows.length&&!stopping){const row=data.rows[index++];try{const result=await check(row);if(result===true)responding++;else if(result===false)noResponse++;else unknown++;}catch(error){errors++;console.error(JSON.stringify({event:'device_monitor_error',code:error.code||'CHECK_FAILED'}));}}}));
 console.log(JSON.stringify({event:'device_monitor_cycle',total:data.rows.length,responding,noResponse,unknown,errors,dry}));
}

try{do{const start=Date.now();await cycle();if(once||stopping)break;await new Promise(resolve=>setTimeout(resolve,Math.max(1000,30000-(Date.now()-start))));}while(!stopping);}catch(error){console.error(JSON.stringify({event:'device_monitor_fatal',code:error.code||'ERROR'}));process.exitCode=1;}finally{await pool.end();}
