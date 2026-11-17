const allowedUrls=new Set([
 'stun:stun.cloudflare.com:3478',
 'turn:turn.cloudflare.com:3478?transport=udp',
 'turns:turn.cloudflare.com:443?transport=tcp',
]);

// Only short-lived relay credentials leave this module. Never return the API token.
export function nodevoiceTurn({keyId='',apiToken='',fetcher=fetch,now=Date.now}={}){
 const configured=Boolean(/^[A-Za-z0-9_-]{1,128}$/.test(keyId)&&apiToken.length>=20);
 return {
  configured,
  async credentials(){
   if(!configured)throw Object.assign(new Error('Áudio externo ainda não configurado.'),{status:503,code:'TURN_NOT_CONFIGURED'});
   let response;
   try{
    response=await fetcher('https://rtc.live.cloudflare.com/v1/turn/keys/'+encodeURIComponent(keyId)+'/credentials/generate-ice-servers',{
     method:'POST',headers:{Authorization:'Bearer '+apiToken,'Content-Type':'application/json'},body:JSON.stringify({ttl:900}),signal:AbortSignal.timeout(5000),redirect:'error',
    });
   }catch{throw Object.assign(new Error('Não foi possível preparar o áudio externo.'),{status:503,code:'TURN_UNAVAILABLE'});}
   if(response.status!==201)throw Object.assign(new Error('Não foi possível preparar o áudio externo.'),{status:503,code:'TURN_UNAVAILABLE'});
   const raw=await response.text();
   if(raw.length>32768)throw Object.assign(new Error('Resposta de áudio inválida.'),{status:503,code:'TURN_INVALID_RESPONSE'});
   let data;try{data=JSON.parse(raw);}catch{throw Object.assign(new Error('Resposta de áudio inválida.'),{status:503,code:'TURN_INVALID_RESPONSE'});}
   const iceServers=[];
   for(const item of Array.isArray(data.iceServers)?data.iceServers:[]){
    const urls=(Array.isArray(item.urls)?item.urls:[item.urls]).filter(u=>allowedUrls.has(u));
    if(!urls.length)continue;
    const server={urls};
    if(urls.some(u=>u.startsWith('turn:')||u.startsWith('turns:'))){
     if(typeof item.username!=='string'||typeof item.credential!=='string'||item.username.length>1024||item.credential.length>1024||!item.username||!item.credential)continue;
     server.username=item.username;server.credential=item.credential;
    }
    iceServers.push(server);
   }
   if(!iceServers.some(s=>s.urls.some(u=>u.startsWith('turn:')||u.startsWith('turns:'))))throw Object.assign(new Error('Resposta de áudio inválida.'),{status:503,code:'TURN_INVALID_RESPONSE'});
   return {iceServers,expiresAt:new Date(now()+900000).toISOString()};
  }
 };
}

