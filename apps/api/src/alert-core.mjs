// Keep the event decision independent of UI and delivery providers.
const knownParkingStates = new Set(['free', 'occupied']);
const severities = new Set(['low', 'medium', 'high', 'critical']);

export function parkingTransition(previous, current, now = Date.now()) {
  if (!previous || !current || !knownParkingStates.has(previous.state) || !knownParkingStates.has(current.state)) return null;
  if (previous.state === current.state || previous.revision !== current.revision) return null;
  const previousAt = Date.parse(previous.observedAt);
  const currentAt = Date.parse(current.observedAt);
  if (!Number.isFinite(previousAt) || !Number.isFinite(currentAt) || currentAt < previousAt || currentAt > now + 30000 || now - previousAt > 60000) return null;
  return { type: 'parking.' + current.state, title: current.state === 'free' ? 'Vaga livre' : 'Vaga ocupada', severity: 'low' };
}

export function incidentAlert(incident) {
  if (!incident || !incident.id || !incident.kind) return null;
  const titles = {person_zone: 'Pessoa detectada', vehicle_zone: 'Veículo detectado', motion_zone: 'Movimento detectado', loitering: 'Permanência detectada', camera_health: 'Câmera requer atenção'};
  // Line crossing is deliberately excluded until the detector is validated.
  if (!Object.hasOwn(titles, incident.kind)) return null;
  return { type: 'video.' + incident.kind, title: titles[incident.kind], severity: severities.has(incident.severity) ? incident.severity : 'medium' };
}

export function shouldNotifyLpr(previousAt, currentAt, now=Date.now()) {
  const current=Date.parse(currentAt), previous=previousAt===null?null:Date.parse(previousAt);
  if(!Number.isFinite(current)||current>now+30000||now-current>60000)return false;
  return previous===null||(Number.isFinite(previous)&&current-previous>=300000);
}

export function lockScreenPayload(alertId) {
  if (typeof alertId !== 'string' || !/^[0-9a-f-]{36}$/i.test(alertId)) throw new TypeError('Identificador inválido');
  return {title: 'NodeOS', body: 'Você tem uma nova notificação.', alertId};
}
