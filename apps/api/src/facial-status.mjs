// Connectivity only: never creates users, sends photos or changes permissions.
export async function refreshFacialStatus(devices, {routeInterface, tcpOpen, interfaceName, now = () => new Date().toISOString()}) {
  const result = new Array(devices.length);
  let next = 0;
  async function worker() {
    while (next < devices.length) {
      const index = next++, device = devices[index];
      let reachable = false;
      try {
        const correctRoute = !device.requires_tunnel || await routeInterface(device.connection_address||device.ip_address) === interfaceName;
        reachable = correctRoute && await tcpOpen(String(device.connection_address||device.ip_address), Number(device.api_port) || 80, 1500);
      } catch { /* Fail closed instead of repeating stale ONLINE. */ }
      const {api_port, requires_tunnel, connection_address, ...publicDevice} = device;
      result[index] = {...publicDevice, status: reachable ? 'online' : 'offline', status_checked_at: now()};
    }
  }
  await Promise.all(Array.from({length:Math.min(4, devices.length)}, worker));
  return result;
}
