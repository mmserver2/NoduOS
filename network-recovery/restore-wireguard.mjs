import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export function validatePeers(rows) {
  const cidr = value => {
    const match = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(value || '');
    return match && match[1].split('.').every(n => Number(n) <= 255) && Number(match[2]) >= 16 && Number(match[2]) <= 32;
  };
  const keys = new Set(), ranges = new Set();
  for (const row of rows) {
    if (!/^[A-Za-z0-9+/]{43}=$/.test(row.peer_public_key || '') || !cidr(row.client_tunnel_address) || !cidr(row.remote_subnet)) throw new Error('Invalid registered peer; no changes applied');
    if (keys.has(row.peer_public_key) || ranges.has(row.remote_subnet) || ranges.has(row.client_tunnel_address)) throw new Error('Conflicting registered peers; no changes applied');
    keys.add(row.peer_public_key); ranges.add(row.remote_subnet); ranges.add(row.client_tunnel_address);
  }
  return rows;
}

export function restore() {
  const run = (cmd, args) => execFileSync(cmd, args, {encoding:'utf8', timeout:15000, stdio:['ignore','pipe','pipe']});
  // Database is the source of truth; never print keys or device credentials.
  const sql = "SELECT COALESCE(json_agg(t),'[]'::json) FROM (SELECT peer_public_key,client_tunnel_address,remote_subnet FROM ops.network_tunnels WHERE status IN ('active','connected') AND peer_public_key IS NOT NULL) t";
  const peers = validatePeers(JSON.parse(run('/usr/sbin/runuser',['-u','postgres','--','/usr/bin/psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-d','noduos','-c',sql])));
  for (const row of peers) {
    run('/usr/bin/wg',['set','wg0','peer',row.peer_public_key,'allowed-ips',`${row.client_tunnel_address},${row.remote_subnet}`,'persistent-keepalive','25']);
    run('/usr/sbin/ip',['route','replace',row.remote_subnet,'dev','wg0']);
  }
  if (peers.length) run('/usr/bin/wg-quick',['save','wg0']);
  console.log(`WireGuard: ${peers.length} registered peer(s) restored and persisted.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { restore(); } catch { console.error('WireGuard recovery failed; check database, interface and registered network configuration.'); process.exitCode=1; }
}
