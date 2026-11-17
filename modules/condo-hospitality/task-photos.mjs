import {spawn} from 'node:child_process';

const photoError=(message,status=400)=>Object.assign(new Error(message),{status,code:'FLAT_TASK_PHOTO'});

export async function normalizeTaskPhoto(value){
 if(typeof value!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)||value.length>950000)
  throw photoError('Escolha uma foto válida. O aplicativo prepara a imagem antes do envio.');
 const input=Buffer.from(value.slice('data:image/jpeg;base64,'.length),'base64');
 if(input.length<100||input.length>700000||input[0]!==255||input[1]!==216)
  throw photoError('A foto precisa ser JPEG e ter até 700 KB após o preparo.');
 return new Promise((resolve,reject)=>{
  const child=spawn('ffmpeg',['-hide_banner','-loglevel','error','-max_pixels','20000000','-f','image2pipe','-vcodec','mjpeg','-i','pipe:0','-vf',"scale=w='min(1440,iw)':h='min(1440,ih)':force_original_aspect_ratio=decrease",'-frames:v','1','-q:v','6','-f','image2pipe','-vcodec','mjpeg','pipe:1'],{stdio:['pipe','pipe','ignore']});
  const chunks=[];let size=0;let done=false;
  const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);if(error)reject(error);else resolve(result);};
  const timer=setTimeout(()=>{child.kill();finish(photoError('Tempo limite ao preparar foto.'));},12000);
  child.stdout.on('data',chunk=>{size+=chunk.length;if(size>700000)child.kill();else chunks.push(chunk);});
  child.on('error',()=>finish(photoError('Não foi possível processar a foto.')));
  child.on('close',code=>{if(code!==0||size<100||size>700000)return finish(photoError('Não foi possível preparar a foto. Tente outra imagem.'));finish(null,Buffer.concat(chunks));});
  child.stdin.on('error',()=>{});
  child.stdin.end(input);
 });
}

export function sendTaskPhoto(res,data){
 res.writeHead(200,{'content-type':'image/jpeg','content-length':data.length,'cache-control':'private, no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'"});
 res.end(data);
}
