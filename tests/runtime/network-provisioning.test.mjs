import test from 'node:test';
import assert from 'node:assert/strict';
import {mikrotikScript,recoveryScript,configurationArtifacts,publicKeyCommand} from '../../modules/condo-network/provisioning.mjs';
const tunnel={id:'12345678-1234-4234-8234-123456789abc',interface_name:'wg-client',client_tunnel_address:'10.80.0.2/32',remote_subnet:'192.168.70.0/24',name:'test $[/system reboot]'};
const profile={serverPublicKey:Buffer.alloc(32,1).toString('base64'),serverAddress:'10.80.0.1/24',clientPool:'10.80.0.0/24',endpointHost:'vpn.example.com',endpointPort:52123};
test('configuration uses installation data, not Beedo WAN names or addresses',()=>{
  const script=mikrotikScript(tunnel,profile);
  for(const marker of ['wg-client','10.80.0.1','10.80.0.2/32','192.168.70.0/24','vpn.example.com','52123','persistent-keepalive=25s'])assert.ok(script.includes(marker),marker);
  for(const marker of ['pppoe-out1','ether2-dhcp','170.81.77.186','192.168.20.0','191.186.153.222','test $'])assert.ok(!script.includes(marker),marker);
  assert.doesNotMatch(script,/\/ip\/firewall\/nat|forward-return/);
});
test('installation remains separated when clipboard collapses line breaks',()=>{
  for(const script of [mikrotikScript(tunnel,profile)]){
    const lines=script.split('\n');
    assert.ok(lines.every(line=>line.endsWith('{')||line.endsWith(';')));
    assert.doesNotMatch(script,/#/);
    assert.match(script.replaceAll('\n',' '),/:local nodeosLanIp "";\s+:local nodeosLanCount 0;/);
  }
});
test('script does not cycle interface, change keys, bulk edit routes or delete NAT rules',()=>{
  const script=mikrotikScript(tunnel,profile);
  assert.doesNotMatch(script,/\/interface\/wireguard (?:disable|enable|remove)|private-key=|\/ip\/route (?:set|remove)|\/ip\/firewall\/nat (?:set|remove)/);
  assert.doesNotMatch(script,/use-script-permissions/);
  assert.doesNotMatch(script,/\/system\/scheduler set/);
  assert.match(script,/dst-address=10\.80\.0\.1\/32\] do=/);
  assert.match(script,/\[:tostr \[\/ip\/route get \$r gateway\]\] = "wg-client"/);
  assert.match(script,/\[\/ip\/route get \$r disabled\] = false/);
  assert.match(script,/else=\{ \/interface\/wireguard\/peers set \$nodeosPeer .*persistent-keepalive=25s/);
});
test('recovery respects manual disable, requires consecutive failures and has cooldown',()=>{
  const script=recoveryScript(tunnel,profile);
  for(const marker of ['get $peer disabled','get $wg disabled','($age < 3m)','< 3','backoff 2m','backoff 15m','interval=20s','start-time=startup','listen-port=$nextPort','dedicated single-peer interface required'])assert.ok(script.includes(marker),marker);
  assert.doesNotMatch(script,/\/system reboot|\/interface\/pppoe|\/interface\/wireguard\/peers (?:disable|enable|remove)/);
  assert.match(script,/script name collision/);
  assert.match(script,/timer name collision/);
});
test('generated configuration does not claim installation or WAN failover proven',()=>{
  const value=configurationArtifacts(tunnel,profile);
  assert.equal(value.installationStatus,'not_verified');
  assert.equal(value.wanFailoverStatus,'requires_per_link_validation');
  assert.match(value.rollbackCommand,/scheduler disable/);
  assert.doesNotMatch(value.rollbackCommand,/remove|wireguard/);
  assert.match(publicKeyCommand(tunnel),/public-key\]/);
  assert.doesNotMatch(publicKeyCommand(tunnel),/print detail/);
});

test('scheduled recovery can retain global state without broad permissions or permission bypass',()=>{
  const script=recoveryScript(tunnel,profile);
  const policies=[...script.matchAll(/policy=([a-z,]+)/g)].map(m=>m[1].split(',').sort());
  assert.ok(policies.length>=4,'script and scheduler creation and update must specify execution policy');
  for(const policy of policies)assert.deepEqual(policy,['policy','read','test','write']);
  assert.doesNotMatch(script,/dont-require-permissions=yes/);
});
test('configuration names are stable per tunnel and independent across installations',()=>{
  assert.equal(recoveryScript(tunnel,profile),recoveryScript(tunnel,profile));
  const other={...tunnel,id:'22345678-1234-4234-8234-123456789abc'};
  assert.notEqual(configurationArtifacts(tunnel,profile).rollbackCommand,configurationArtifacts(other,profile).rollbackCommand);
});
test('untrusted database and profile values cannot inject RouterOS commands',()=>{
  for(const bad of [undefined,'','wg-x"; /system reboot','wg-x\n','wg-$x'])assert.throws(()=>mikrotikScript({...tunnel,interface_name:bad},profile));
  for(const [key,value] of [['endpointHost','vpn.example.com; /system reboot'],['endpointHost','999.999.999.999'],['endpointPort',0],['endpointPort',65536],['serverPublicKey','$(unsafe)'],['clientPool','10.0.0.0/24\n/system reboot'],['serverAddress','x/24']])assert.throws(()=>mikrotikScript(tunnel,{...profile,[key]:value}));
  assert.throws(()=>mikrotikScript({...tunnel,id:'../other'},profile));
});
