// Pure network policy owned by condo.network. No equipment is contacted here.
function deny(message) { throw Object.assign(new Error(message),{status:400,code:"NETWORK_SCOPE_INVALID"}); }
export function ipv4Number(value) {
  if(typeof value!=="string" || !/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(value)) return null;
  const parts=value.split(".").map(Number);
  return parts.some(part=>part>255) ? null : parts.reduce((result,part)=>result*256+part,0);
}
export function networkRange(value) {
  if(typeof value!=="string" || !/^.+\/(0|[1-9]\d?)$/.test(value)) return null;
  const [host,bits]=value.split("/");const address=ipv4Number(host);const prefix=Number(bits);
  if(address===null || prefix>32)return null;
  const size=2**(32-prefix);const first=Math.floor(address/size)*size;
  return {first,last:first+size-1,prefix,address,size};
}
export function validateRemoteNetwork(value,routerIp,protectedCidrs=[]) {
  const range=networkRange(value);const router=ipv4Number(routerIp);
  if(!range || range.prefix<23 || range.prefix>30 || range.address!==range.first) deny("Use uma rede canônica entre /23 e /30");
  const privateRanges=["10.0.0.0/8","172.16.0.0/12","192.168.0.0/16"].map(networkRange);
  if(!privateRanges.some(item=>range.first>=item.first&&range.last<=item.last))deny("Somente redes privadas de condomínio são aceitas");
  if(router===null || router<=range.first || router>=range.last)deny("O roteador deve ser um endereço utilizável da rede");
  for(const cidr of protectedCidrs){const blocked=networkRange(cidr);if(!blocked)deny("Rede protegida inválida na configuração");if(range.first<=blocked.last&&blocked.first<=range.last)deny("Rede remota sobrepõe uma rede protegida do servidor");}
  return range;
}
export function validateDeviceAddress(address,range,routerIp) {
  const value=ipv4Number(address);
  if(value===null||value<=range.first||value>=range.last||address===routerIp)deny("Endereço de equipamento inválido ou reservado ao roteador");
}
export async function readBoundedText(response,limit=16000) {
  if(!response.body)return "";
  const reader=response.body.getReader();const chunks=[];let length=0;
  try{while(length<limit){const {done,value}=await reader.read();if(done)break;const chunk=value.subarray(0,limit-length);chunks.push(Buffer.from(chunk));length+=chunk.length;}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return Buffer.concat(chunks).toString("utf8");
}
