// Run as root against the explicitly named staging clone only. Never creates
// a production session, contacts a device or calls a mutating network endpoint.
import {execFileSync,spawn} from 'node:child_process';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const database='noduos_vision_stage_20261022';
assert.equal(new URL(process.env.DATABASE_URL).pathname,`/${database}`);
const sql=q=>execFileSync('/usr/sbin/runuser',['-u','postgres','--','/usr/bin/psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-d',database,'-c',q],{encoding:'utf8'}).trim();
const scope=JSON.parse(sql(`SELECT row_to_json(s) FROM (SELECT m.user_id,m.tenant_id,m.context_id,t.id AS tunnel_id,t.condominium_id FROM core.memberships m JOIN ops.network_tunnels t ON t.tenant_id=m.tenant_id AND t.context_id=m.context_id WHERE m.role IN ('owner','admin') AND m.status='active' ORDER BY t.created_at LIMIT 1) s`));
const token=randomBytes(32).toString('base64url'),sid=randomUUID();
const hash=value=>createHash('sha256').update(value).digest('hex');
sql(`INSERT INTO core.user_sessions(id,user_id,tenant_id,context_id,access_token_hash,refresh_token_hash,access_expires_at,refresh_expires_at) VALUES('${sid}','${scope.user_id}','${scope.tenant_id}','${scope.context_id}','${hash(token)}','${hash(randomBytes(32))}',now()+interval '2 minutes',now()+interval '2 minutes')`);
const uid=Number(execFileSync('id',['-u','nodeos'],{encoding:'utf8'})),gid=Number(execFileSync('id',['-g','nodeos'],{encoding:'utf8'}));
const child=spawn(process.execPath,['apps/api/src/server.mjs'],{uid,gid,env:{...process.env,NODUOS_API_HOST:'127.0.0.1',NODUOS_API_PORT:'4115',NETWORK_VIRTUAL_TRANSPORT:'0'},stdio:'ignore'});
const deadline=setTimeout(()=>child.kill('SIGKILL'),9000);
const base='http://127.0.0.1:4115';
try{
 for(let i=0;i<30;i++){try{if((await fetch(base+'/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const check=async(path,expected=200,auth=true)=>{
  const r=await fetch(base+path,{headers:auth?{authorization:`Bearer ${token}`}:{}});
  assert.equal(r.status,expected,path);return r.status===200?r.json():null;
 };
 await check('/ready');await check('/v1/network/profile',401,false);
 const profile=await check('/v1/network/profile');assert.equal(profile.virtualTransportEnabled,false);
 await check('/v1/auth/me');await check('/v1/overview');
 const tunnels=await check('/v1/network/tunnels');assert.ok(tunnels.items.length);
 const plan=await check(`/v1/network/tunnels/${scope.tunnel_id}/transport-plan`);
 assert.equal(plan.applied,false);assert.equal(plan.currentMode,'legacy');assert.ok(plan.candidateSubnet);assert.match(plan.mikrotikScript,/netmap/);
 const devices=await check(`/v1/condominiums/${scope.condominium_id}/devices`);
 assert.ok(devices.items.length);for(const d of devices.items)assert.equal(d.connection_address,d.ip_address);
 const foreign=await check(`/v1/network/tunnels/${randomUUID()}/transport-plan`,404);
 console.log('PASS: isolated HTTP health, auth, inventory, plan, legacy addresses and foreign-ID denial');
}finally{
 clearTimeout(deadline);child.kill('SIGTERM');
 await new Promise(resolve=>{child.once('exit',resolve);setTimeout(()=>{child.kill('SIGKILL');resolve();},1500).unref();});
 sql(`DELETE FROM core.user_sessions WHERE id='${sid}'`);
}
