import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {readMip} from './mip-read.mjs';
const db=sql=>execFileSync('runuser',['-u','postgres','--','psql','-d','noduos','-At','-v','ON_ERROR_STOP=1'],{input:sql,encoding:'utf8'}).trim();
const quote=v=>"'"+String(v).replaceAll("'","''")+"'";
const json=v=>quote(JSON.stringify(v))+'::jsonb';
const pid=execFileSync('systemctl',['show','noduos-api','-p','MainPID','--value'],{encoding:'utf8'}).trim();
for(const e of readFileSync(`/proc/${pid}/environ`,'utf8').split('\0'))for(const k of ['DEVICE_SECRET_KEY','DEVICE_SECRET_DIR'])if(e.startsWith(k+'='))process.env[k]=e.slice(k.length+1);
const {decryptDeviceSecret}=await import('/opt/noduos/current/apps/api/src/device-secrets.mjs');
const rows=JSON.parse(db("SELECT coalesce(json_agg(x),'[]') FROM (SELECT d.id,d.tenant_id,d.context_id,host(d.ip_address) AS address,coalesce(d.api_port,12356) AS port,s.cursor FROM ops.devices d LEFT JOIN ops.mip_access_state s ON s.device_id=d.id AND s.tenant_id=d.tenant_id AND s.context_id=d.context_id WHERE d.integration_protocol='intelbras-mip1000') x"));
const txt=(b,a,n)=>b.subarray(a,a+n).toString('latin1').split('\0')[0].trim();
const methods={0:'Senha',1:'Tag RFID',2:'Controle remoto',3:'Apartamento',4:'Botoeira',5:'Comando remoto',6:'Digital',27:'Reconhecimento facial'};
for(const d of rows){const keys=[d.tenant_id,d.context_id,d.id].map(quote).join(',');try{
 const sample=await readMip({address:d.address,port:d.port},await decryptDeviceSecret(d.id),Number(d.cursor||0));
 const devices=sample.devices.map(x=>{const b=Buffer.from(x.bytes,'base64');if(b.length<100)throw Error('MIP_DEVICE_TRUNCATED');return {id:x.id,name:txt(b,4,34),address:b[54],outputs:[txt(b,66,17),txt(b,83,17)]};});
 let sql='BEGIN;';
 for(const e of sample.events){const b=Buffer.from(e.bytes,'base64');if(b.length<61)throw Error('MIP_EVENT_TRUNCATED');const child=devices.find(x=>x.id===b.readUInt32LE(8));const type=b[25],output=b[24];const date=`${2000+b[20]}-${String(b[19]).padStart(2,'0')}-${String(b[18]).padStart(2,'0')} ${String(b[21]).padStart(2,'0')}:${String(b[22]).padStart(2,'0')}:${String(b[23]).padStart(2,'0')}`;
 const payload={deviceName:child?.name||`Dispositivo ${b.readUInt32LE(8)}`,childId:b.readUInt32LE(8),output,action:output===255?'Saída não informada':output===3?`${child?.outputs[0]||'Saída 1'} + ${child?.outputs[1]||'Saída 2'}`:child?.outputs[output-1]||`Saída ${output}`,person:txt(b,27,34)||'Responsável não informado pelo equipamento',userId:b.readUInt32LE(4),method:methods[b[16]]||`Recurso ${b[16]}`,type,result:[0,7].includes(type)?'Acesso liberado':[1,2,3,5,6].includes(type)?'Acesso bloqueado':type===24?'Acionamento remoto':`Evento ${type}`};
 sql+=`INSERT INTO ops.mip_access_events VALUES(${keys},${e.id},${quote(date)}::timestamp AT TIME ZONE 'America/Sao_Paulo',${json(payload)}) ON CONFLICT DO NOTHING;`;
 }
 const cursor=sample.events.at(-1)?.id??(Number(d.cursor)>sample.last?sample.last:Number(d.cursor||0));
 sql+=`INSERT INTO ops.mip_access_state VALUES(${keys},${cursor},${json(devices)},now(),NULL) ON CONFLICT(tenant_id,context_id,device_id) DO UPDATE SET cursor=excluded.cursor,devices=excluded.devices,checked_at=now(),error=NULL;COMMIT;`;db(sql);
 console.log(JSON.stringify({device:d.id,read:sample.events.length,cursor,last:sample.last}));
 }catch(e){db(`INSERT INTO ops.mip_access_state(tenant_id,context_id,device_id,error) VALUES(${keys},'Falha na coleta de eventos') ON CONFLICT(tenant_id,context_id,device_id) DO UPDATE SET error=excluded.error;`);console.error(JSON.stringify({device:d.id,error:e.code||e.message}));}}
