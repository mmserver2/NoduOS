const catalog=[
 {id:'hikvision.ds-k1t671m-l',manufacturer:'Hikvision',model:'DS-K1T671M-L',kind:'facial',protocol:'hikvision-isapi',scheme:'http',port:80,status:'ready',label:'Facial MinMoe · ISAPI',features:['device-info','people','access-events','door-control']},
 {id:'hikvision.ds-k1t341cmf',manufacturer:'Hikvision',model:'DS-K1T341CMF',kind:'facial',protocol:'hikvision-isapi',scheme:'http',port:80,status:'catalog',label:'Facial · aguardando homologação',features:[]},
 {id:'hikvision.ds-k1t673dx',manufacturer:'Hikvision',model:'DS-K1T673DX',kind:'facial',protocol:'hikvision-isapi',scheme:'http',port:80,status:'catalog',label:'Facial · aguardando homologação',features:[]},
 {id:'hikvision.ds-2cd2043g2-i',manufacturer:'Hikvision',model:'DS-2CD2043G2-I',kind:'camera',protocol:'onvif',scheme:'http',port:80,status:'catalog',label:'Câmera IP · aguardando homologação',features:[]},
 {id:'hikvision.ds-7608ni-k1',manufacturer:'Hikvision',model:'DS-7608NI-K1',kind:'nvr',protocol:'hikvision-isapi',scheme:'http',port:80,status:'catalog',label:'NVR · aguardando homologação',features:[]},
 {id:'intelbras.im5',manufacturer:'Intelbras',model:'iM5',kind:'camera',protocol:'intelbras-onvif-rtsp',scheme:'rtsp',port:554,status:'ready',label:'Câmera Wi-Fi · RTSP / ONVIF',features:['live-stream','onvif-profile-s'],streamPath:'cam/realmonitor?channel=1&subtype=0'},
 {id:'intelbras.imx-c',manufacturer:'Intelbras',model:'iMX-C',kind:'camera',protocol:'intelbras-onvif-rtsp',scheme:'rtsp',port:554,status:'ready',label:'Câmera Wi-Fi · RTSP / ONVIF',features:['live-stream','onvif-profile-s'],streamPath:'cam/realmonitor?channel=1&subtype=0'},
 {id:'intelbras.im7',manufacturer:'Intelbras',model:'iM7',kind:'camera',protocol:'intelbras-onvif-rtsp',scheme:'rtsp',port:554,status:'ready',label:'Câmera Wi-Fi · RTSP / ONVIF',features:['live-stream','onvif-profile-s'],streamPath:'cam/realmonitor?channel=1&subtype=0'},
 {id:'intelbras.ss-3540-mf-face-lite',manufacturer:'Intelbras',model:'SS 3540 MF Face Lite',kind:'facial',protocol:'intelbras-isapi',scheme:'http',port:80,status:'catalog',label:'Facial · aguardando homologação',features:[]},
 {id:'intelbras.vip-3430-b-g2',manufacturer:'Intelbras',model:'VIP 3430 B G2',kind:'camera',protocol:'onvif',scheme:'http',port:80,status:'catalog',label:'Câmera IP · aguardando homologação',features:[]},
 {id:'dahua.asi7213x-t1',manufacturer:'Dahua',model:'ASI7213X-T1',kind:'facial',protocol:'dahua-cgi',scheme:'http',port:80,status:'catalog',label:'Facial · aguardando homologação',features:[]},
 {id:'dahua.ipc-hfw2431t-zs',manufacturer:'Dahua',model:'IPC-HFW2431T-ZS',kind:'camera',protocol:'onvif',scheme:'http',port:80,status:'catalog',label:'Câmera IP · aguardando homologação',features:[]},
 {id:'controlid.idface',manufacturer:'Control iD',model:'iDFace',kind:'facial',protocol:'controlid-api',scheme:'http',port:80,status:'catalog',label:'Facial · aguardando homologação',features:[]},
 {id:'zkteco.speedface-v5l',manufacturer:'ZKTeco',model:'SpeedFace V5L',kind:'facial',protocol:'zkteco-api',scheme:'http',port:80,status:'catalog',label:'Facial · aguardando homologação',features:[]},
 {id:'suprema.facestation-f2',manufacturer:'Suprema',model:'FaceStation F2',kind:'facial',protocol:'suprema-api',scheme:'https',port:443,status:'catalog',label:'Facial · aguardando homologação',features:[]},
 {id:'jfl.amt-8000',manufacturer:'JFL',model:'AMT 8000',kind:'alarm',protocol:'jfl-api',scheme:'http',port:80,status:'catalog',label:'Central de alarme · aguardando homologação',features:[]},
 {id:'nice.genno-open',manufacturer:'Nice',model:'Genno Open',kind:'access-control',protocol:'nice-api',scheme:'http',port:80,status:'catalog',label:'Controladora · aguardando homologação',features:[]}
];
export const deviceProfiles=Object.freeze(catalog);
export const deviceProfileById=(id)=>catalog.find(profile=>profile.id===id)||null;
