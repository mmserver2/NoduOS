import test from 'node:test';
import assert from 'node:assert/strict';
import {parseInstallationReport} from '../../modules/condo-network/router-identification.mjs';
const tunnel={id:'12345678-1234-4234-8234-123456789abc',remote_subnet:'192.168.1.0/24',router_ip:null};
const key=Buffer.alloc(32,7).toString('base64');
test('accepts a public key wrapped by a terminal without weakening validation',()=>{
 const report=`NODEOS|${tunnel.id}|192.168.1.1|${key.slice(0,18)}\n ${key.slice(18)}`;
 assert.deepEqual(parseInstallationReport(tunnel,{installationReport:report}),{routerIp:'192.168.1.1',publicKey:key});
 assert.throws(()=>parseInstallationReport(tunnel,{installationReport:report.replace(key.slice(0,18),key.slice(0,18)+'!')}));
 assert.throws(()=>parseInstallationReport(tunnel,{installationReport:report.replace(tunnel.id,'12345678-1234-4234-8234-123456789abd')}));
});
