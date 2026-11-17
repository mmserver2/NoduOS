import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status,code:'COWORK_PHOTO'});};
export const photoPath=(context,id)=>`/api/v1/public/cowork-media/${context}/${id}`;
export function photoId(url,context){const m=typeof url==='string'&&url.match(/^\/api\/v1\/public\/cowork-media\/([0-9a-f-]{36})\/([0-9a-f-]{36})$/);return m&&m[1]===context?m[2]:null;}
export async function normalizePhoto(data){
 if(typeof data!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(data)||data.length>950000)fail('Envie uma foto JPG, PNG ou WebP pelo seletor de arquivos.');
 const input=Buffer.from(data.split(',')[1],'base64');if(input.length>700000||input[0]!==255||input[1]!==216)fail('Foto inválida ou muito grande.');
 return new Promise((resolve,reject)=>{const child=spawn('ffmpeg',['-hide_banner','-loglevel','error','-max_pixels','20000000','-f','image2pipe','-vcodec','mjpeg','-i','pipe:0','-vf',"scale=w='min(1600,iw)':h='min(1600,ih)':force_original_aspect_ratio=decrease",'-frames:v','1','-q:v','5','-f','image2pipe','-vcodec','mjpeg','pipe:1'],{stdio:['pipe','pipe','ignore']});const chunks=[];let size=0;const timer=setTimeout(()=>{child.kill();reject(Object.assign(new Error('Tempo limite ao preparar foto.'),{status:400}));},12000);child.stdout.on('data',b=>{size+=b.length;if(size>700000){child.kill();}else chunks.push(b);});child.on('error',reject);child.on('close',code=>{clearTimeout(timer);if(code!==0||size<100||size>700000)reject(Object.assign(new Error('Não foi possível preparar essa foto. Tente outra imagem.'),{status:400}));else resolve(Buffer.concat(chunks));});child.stdin.on('error',()=>{});child.stdin.end(input);});
}
export function sendPhoto(res,data){res.writeHead(200,{'content-type':'image/jpeg','content-length':data.length,'cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'"});res.end(data);}
export async function photoManagement(req,res,url,s,cid,{withTenant,readJson,send,audit,rateLimit,clientIp}){
 if(!url.pathname.startsWith('/v1/cowork/photos'))return false;
 const m=url.pathname.match(/^\/v1\/cowork\/photos\/([0-9a-f-]{36})$/);
 if(m&&req.method==='GET'){const data=await withTenant(s,async c=>(await c.query('SELECT data FROM cowork.photos WHERE id=$1 AND context_id=$2',[m[1],s.contextId])).rows[0]?.data);if(!data)fail('Foto não encontrada.',404);sendPhoto(res,data);return true;}
 if(url.pathname==='/v1/cowork/photos'&&req.method==='POST'){
  rateLimit('cowork-photo:'+s.userId,30,60000);const b=await readJson(req);const data=await normalizePhoto(b.data);const id=randomUUID();
  await withTenant(s,async c=>{await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[s.contextId]);const n=(await c.query('SELECT count(*)::int AS n FROM cowork.photos WHERE context_id=$1',[s.contextId])).rows[0].n;if(n>=120)fail('Limite de armazenamento de fotos atingido. Solicite ao administrador a limpeza das imagens sem uso.',409);await c.query('INSERT INTO cowork.photos(id,tenant_id,context_id,data) VALUES($1,$2,$3,$4)',[id,s.tenantId,s.contextId,data]);await audit(c,s,'cowork.photo.uploaded','CoworkPhoto',id,cid);});send(res,201,{url:photoPath(s.contextId,id)},cid);return true;
 }
 fail('Operação de foto não disponível.',405);
}
