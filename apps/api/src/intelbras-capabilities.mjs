export const CAMERA_API_SOURCE='https://botminio.apps.intelbras.com.br/dvr/HTTP_API_V3_59_Intelbras.pdf';
export const ALARM_SDK_SOURCE='https://botminio.apps.intelbras.com.br/sdk-api/SDKCentraisDeAlarmeIntelbras-v1.0.1.zip';
const cap=(id,label,section,requirement,implementation='documented')=>({id,label,section,requirement,implementation});
export const cameraCapabilities=Object.freeze([
 cap('live-stream','Vídeo ao vivo e gravação pelo Frigate','4.1.1','RTSP habilitado','implemented'),
 cap('substream','Stream secundário para detecção','4.1.1','Quantidade de streams informada pelo equipamento'),
 cap('camera-inspection','Consultar modelo, firmware e versão da API','4.6.8–4.6.17','API HTTP e credenciais válidas','implemented'),
 cap('snapshot','Foto instantânea','4.4','Câmera com snapshot CGI'),
 cap('video-encoding','Resolução, codec, bitrate e FPS','4.5','Capacidades do codificador'),
 cap('image-settings','Imagem, exposição, contraluz e balanço de branco','5','Capacidades de imagem'),
 cap('day-night','Dia/noite e infravermelho','5','Hardware e firmware compatíveis'),
 cap('privacy-mask','Máscaras de privacidade','4.5.18–4.5.19','Capacidade de máscara'),
 cap('motion-events','Eventos de movimento, perda e obstrução de vídeo','4.9.17','Assinatura de eventos suportada'),
 cap('event-heartbeat','Supervisão da conexão de eventos','4.9.17','Parâmetro heartbeat suportado'),
 cap('smart-motion','Detecção de pessoa e veículo pela câmera','4.9.17','Modelo com SMD/IA; não presumido na linha 1230'),
 cap('tripwire-intrusion','Linha virtual e intrusão','4.9.17','Modelo com análise inteligente'),
 cap('object-events','Objeto abandonado ou removido','4.9.17','Modelo com análise inteligente'),
 cap('face-events','Detecção e reconhecimento facial','4.9.17 / AI APIs','Modelo com recurso facial'),
 cap('plate-events','Leitura de placas na câmera','AI APIs','Modelo com ANPR/LPR nativo; distinto do LPR do Frigate'),
 cap('people-counting','Contagem de pessoas e mapa de calor','AI APIs','Modelo com análise inteligente'),
 cap('ptz','Movimento PTZ, presets e tours','PTZ APIs','Câmera motorizada; não disponível em lentes fixas'),
 cap('audio','Áudio, intercomunicação e detecção sonora','Audio APIs','Microfone/alto-falante e canais de áudio'),
 cap('alarm-io','Entradas de alarme e saídas físicas','4.9','Hardware com entradas/saídas'),
 cap('storage-playback','Armazenamento, busca, reprodução e exportação','4.1 / Storage APIs','Cartão ou gravador compatível'),
 cap('time-network','Hora, NTP, rede e diagnóstico','4.6 / Network APIs','Permissão de configuração'),
 cap('users-security','Contas, permissões e autenticação','4.7','Permissão administrativa'),
 cap('logs-health','Logs e informações de funcionamento','4.6','Firmware compatível'),
 cap('maintenance','Reinício, restauração e atualização','4.6','Procedimento de manutenção; nunca automático no scanner'),
]);
export const alarmCapabilities=Object.freeze([
 cap('receiver-session','Conexão persistente e supervisão TCP','1 / 2','Central conecta ao receptor; vínculo por cliente'),
 cap('contact-id','Eventos Contact-ID, horário e restauração','2','Receptor e conta de monitoramento configurados'),
 cap('alarm-identity','Modelo, firmware, MAC e comunicação','2','Sessão IsecNet autenticada'),
 cap('alarm-status','Estado geral, zonas e partições','4 / 3.3','AMT 2018 E Smart: comando 5D'),
 cap('power-tamper','Energia, bateria, tamper e falhas','4 / 3.3','Mapa do modelo e firmware'),
 cap('smart-sensors','Sensores sem fio e supervisão Smart','4 / 3.3','AMT 2018 E Smart e sensores compatíveis'),
 cap('arm-disarm','Arme e desarme por partição','4 / 4.1–4.2','Senha master/usuário e permissão na central'),
 cap('stay','Arme parcial e stay','4 / 4.1','Modelo e configuração compatíveis'),
 cap('bypass','Anular e restaurar zonas','4 / 5.3','Permissão do usuário e estado da central'),
 cap('pgm','Acionar saídas PGM','4 / 5.2','Quantidade e permissões do modelo'),
 cap('siren-panic','Sirene e pânico','4 / 5.1,5.4,5.5','Ação física explícita; homologação necessária'),
 cap('programming','Configurações, dispositivos e nomes','5','Senha de programação; acesso remoto não substitui senha de usuário'),
 cap('alarm-photo','Fotos de sensores com câmera','7','AMT 8000 com sensor compatível; não AMT 2018'),
 cap('alarm-programming-v2','Configuração e diagnóstico da AMT 8000','Mapa EEPROM AMT 8000 V22','Mapa e protocolo V2 próprios da AMT 8000'),
]);
export function intelbrasCameraProfile(id,model,{ready=true,source=CAMERA_API_SOURCE}={}){
 return {id,manufacturer:'Intelbras',model,kind:'camera',protocol:'intelbras-onvif-rtsp',scheme:'rtsp',port:554,rtspPort:554,httpPort:80,
  status:ready?'ready':'catalog',label:ready?'Vídeo RTSP / Frigate · API conforme firmware':'API documentada · aguardando homologação',
  features:ready?['live-stream','camera-inspection']:[],streamPath:'cam/realmonitor?channel=1&subtype=0',substreamPath:'cam/realmonitor?channel=1&subtype=1',
  api:{family:'intelbras-http',referenceVersion:'3.59',authentication:'digest',source,compatibility:'query-device',inspectionSupported:true,modelEvidence:model.startsWith('VIPC')?'https://www.intelbras.com/pt-br/ajuda-download/download/camera-ip-custo-beneficio-com-poe-vipc-1230-b':model.startsWith('VIP 1230')||model==='VIP 5550'?'https://forum.intelbras.com.br/viewtopic.php?t=75881':'https://forum.intelbras.com.br/viewtopic.php?f=3158&p=290183',validation:'protocol-tested; field-validation-per-device'},
  capabilities:cameraCapabilities.map(c=>({...c,implementation:ready?c.implementation:'documented'})),
  compatibilityNote:'A versão 3.59 é a referência documental. Recursos e versão reais dependem do modelo e firmware. IA, áudio, PTZ e armazenamento exigem hardware compatível.'};
}
export function intelbrasAlarmProfile(id,model,modelCode,{smart=false,photo=false}={}){
 return {id,manufacturer:'Intelbras',model,kind:'alarm',protocol:'intelbras-isecnet',scheme:'tcp',port:9009,status:'catalog',label:'IsecNet TCP · receptor e homologação pendentes',features:[],
  api:{family:'intelbras-isecnet',referenceVersion:'1.0.1',source:ALARM_SDK_SOURCE,modelCode,connectionMode:'panel-to-receiver',portRole:'receiver-default',mobileCredential:'master-or-user',programmingCredential:'remote-access'},
  capabilities:alarmCapabilities.filter(c=>(c.id!=='smart-sensors'||smart)&&(!['alarm-photo','alarm-programming-v2'].includes(c.id)||photo)&&(!photo||['receiver-session','contact-id','alarm-identity','alarm-photo','alarm-programming-v2'].includes(c.id))).map(c=>({...c,requirement:c.id==='alarm-status'&&modelCode!==0x34?'Comando e mapa específicos do modelo':c.requirement})),
  compatibilityNote:'Catalogado a partir do SDK. Porta aberta não comprova autenticação. Comandos físicos permanecem indisponíveis até homologar o receptor, a sessão e as permissões.'};
}
