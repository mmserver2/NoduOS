"""Loopback-only, scoped local camera previews for the NodeOS manager wall."""
from __future__ import annotations
import argparse
import ipaddress
import json
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
from uuid import UUID

from windows_secrets import load_credential, save_credential

ORIGIN = 'https://nodeos.com.br'
SERVER = 'https://nodeos.com.br/api/v1/local-camera/source'
HOST = '127.0.0.1'
PORT = 17654
TTL = 300
MAX_STREAMS = 8
SAFE_SECRET = re.compile(r'^[A-Za-z0-9_-]{40,100}$')
SAFE_FILE = re.compile(r'^(?:index\.m3u8|segment-\d{4,}\.ts)$')


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def uid(value):
    try: return str(UUID(value))
    except (ValueError, TypeError, AttributeError): raise ValueError('Identificador inválido') from None


def viewer_header(value):
    if not isinstance(value, str) or not value.startswith('Bearer ') or not SAFE_SECRET.fullmatch(value[7:]):
        raise PermissionError('Sessão inválida')
    return value


def request_source(agent_secret, viewer, camera_id):
    viewer_header(viewer)
    payload=json.dumps({'cameraId':uid(camera_id)}).encode('utf-8')
    request=Request(SERVER,data=payload,method='POST',headers={
        'Authorization':'Bearer '+agent_secret,'X-Nodeos-Grant':viewer,
        'X-Noduos-Csrf':'1','Content-Type':'application/json','Accept':'application/json',
        'User-Agent':'NodeOS-VideoLocal/1.0'})
    try:
        with build_opener(ProxyHandler({}),NoRedirect).open(request,timeout=10) as response:
            source=json.load(response)
    except (HTTPError,URLError,TimeoutError,OSError,ValueError):
        raise PermissionError('Não foi possível autorizar esta câmera neste computador') from None
    address=ipaddress.ip_address(source.get('address',''))
    if address.version!=4 or not address.is_private or address.is_loopback or address.is_link_local:
        raise ValueError('Endereço local da câmera inválido')
    port=source.get('port'); path=source.get('streamPath'); username=source.get('username'); password=source.get('password')
    if not isinstance(port,int) or not 1<=port<=65535 or not isinstance(path,str) or not path or len(path)>300 or '\n' in path or '\r' in path:
        raise ValueError('Configuração da câmera inválida')
    if not isinstance(username,str) or not isinstance(password,str) or not username or not password:
        raise ValueError('Credencial da câmera indisponível')
    return {'name':str(source.get('name','Câmera'))[:120], 'address':str(address), 'port':port,
            'streamPath':path, 'username':username, 'password':password}


def ffmpeg_command(source,directory,ffmpeg,quality='hd'):
    url=('rtsp://'+quote(source['username'],safe='')+':'+quote(source['password'],safe='')+'@'+
         source['address']+':'+str(source['port'])+'/'+source['streamPath'].lstrip('/'))
    return [ffmpeg,'-nostdin','-hide_banner','-loglevel','error','-rtsp_transport','tcp',
            '-timeout','8000000','-i',url,'-an','-vf',('fps=8,scale=640:360:force_original_aspect_ratio=decrease:force_divisible_by=2' if quality=='sd' else 'fps=15,scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2'),
            '-c:v','libx264','-threads','2','-preset','ultrafast','-tune','zerolatency','-crf','23',
            '-maxrate',('650k' if quality=='sd' else '2500k'),'-bufsize',('1300k' if quality=='sd' else '5000k'),'-pix_fmt','yuv420p','-g','15','-sc_threshold','0',
            '-f','hls','-hls_time','1','-hls_list_size','8','-hls_delete_threshold','4',
            '-hls_flags','delete_segments+append_list+temp_file','-hls_segment_filename',
            str(directory/'segment-%04d.ts'),str(directory/'index.m3u8')]


class Relay:
    def __init__(self, root, ffmpeg='ffmpeg', clock=time.time, source_fetch=request_source):
        self.root=Path(root); self.root.mkdir(parents=True,exist_ok=True)
        self.cache=self.root/'cache';self.cache.mkdir(parents=True,exist_ok=True)
        self.ffmpeg=ffmpeg;self.clock=clock;self.source_fetch=source_fetch
        self.lock=threading.RLock();self.sessions={}
        self.cleanup_stale_cache()

    def cleanup_stale_cache(self):
        """Remove only our abandoned video folders, never active sessions."""
        cutoff=self.clock()-3600
        try: entries=list(self.cache.iterdir())
        except OSError:return
        for entry in entries:
            try:
                if not entry.name.startswith('nodeos-camera-') or entry.is_symlink() or (hasattr(entry,'is_junction') and entry.is_junction()):continue
                if entry.is_dir() and entry.stat().st_mtime<cutoff:shutil.rmtree(entry,ignore_errors=True)
            except OSError:continue

    def pair(self, data, viewer):
        condo=uid(data.get('condominiumId')); agent=uid(data.get('agentId')); camera=uid(data.get('cameraId'))
        secret=data.get('secret')
        if not isinstance(secret,str) or not SAFE_SECRET.fullmatch(secret):raise ValueError('Credencial inválida')
        self.source_fetch(secret,viewer_header(viewer),camera)
        metadata=self.root/(condo+'.json')
        previous=None
        try:
            previous=uid(json.loads(metadata.read_text(encoding='utf-8')).get('agentId'))
        except (OSError,ValueError,TypeError):pass
        # One credential per condominium. DPAPI binds it to this Windows account.
        save_credential(self.root/(condo+'.dpapi'),secret)
        temporary=metadata.with_suffix('.json.new')
        temporary.write_text(json.dumps({'agentId':agent}),encoding='utf-8')
        os.replace(temporary,metadata)
        return {'paired':True,'agentId':agent,'condominiumId':condo,'replacedAgentId':previous if previous!=agent else None}

    def start(self, camera, viewer, condominium, quality='hd'):
        if quality not in ('sd','hd'): raise ValueError('Qualidade inválida')
        camera=uid(camera);condominium=uid(condominium);viewer_header(viewer)
        self.sweep()
        with self.lock:
            if len(self.sessions)>=MAX_STREAMS: raise RuntimeError('Limite de câmeras locais atingido')
            files=[self.root/(condominium+'.dpapi')]
        source=None
        for credential in files:
            try:
                secret=load_credential(credential)
                source=self.source_fetch(secret,viewer,camera)
                break
            except (OSError,ValueError,PermissionError): continue
        if source is None: raise PermissionError('Este computador ainda não está conectado ao ambiente ou a câmera não está autorizada')
        ticket=secrets.token_urlsafe(32);directory=Path(tempfile.mkdtemp(prefix='nodeos-camera-',dir=self.cache))
        try:
            process=subprocess.Popen(ffmpeg_command(source,directory,self.ffmpeg,quality),stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
            with self.lock:
                if len(self.sessions)>=MAX_STREAMS:
                    process.terminate();raise RuntimeError('Limite de câmeras locais atingido')
                now=self.clock();self.sessions[ticket]={'camera':camera,'name':source['name'],'dir':directory,'process':process,'started':now,'last':now,'expires':now+TTL,'seen':False}
            return {'previewId':ticket,'name':source['name'],'playlistUrl':f'http://{HOST}:{PORT}/v1/streams/{ticket}/index.m3u8',
                    'statusUrl':f'http://{HOST}:{PORT}/v1/streams/{ticket}/status','expiresAt':int((now+TTL)*1000),'route':'local'}
        except Exception:
            shutil.rmtree(directory,ignore_errors=True);raise

    def stop(self, ticket):
        with self.lock: session=self.sessions.pop(ticket,None)
        if session:
            process=session['process']
            if process.poll() is None:
                process.terminate()
                try: process.wait(timeout=3)
                except subprocess.TimeoutExpired: process.kill();process.wait(timeout=3)
            shutil.rmtree(session['dir'],ignore_errors=True)

    def sweep(self):
        now=self.clock()
        with self.lock:
            expired=[key for key,item in self.sessions.items() if now>=item['expires'] or now-item['last']>45]
        for key in expired:self.stop(key)

    def status(self,ticket):
        with self.lock:
            item=self.sessions.get(ticket)
            if not item:return None
            now=self.clock();item['last']=now
            latest=0
            for segment in item['dir'].glob('segment-*.ts'):
                try:latest=max(latest,segment.stat().st_mtime)
                except OSError:continue
            ready=latest>0 and now-latest<12 and (item['dir']/'index.m3u8').is_file()
            if ready:item['seen']=True
            failed=item['process'].poll() is not None or (not ready and (item['seen'] or now-item['started']>20))
            return {'state':'failed' if failed else 'ready' if ready else 'starting',
                    'message':'Transmissão local indisponível.' if failed else 'Recebendo vídeo pela rede local.' if ready else 'Conectando à câmera local…'}


def make_handler(relay):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*_args):pass  # URLs contain short-lived preview capabilities.
        def allowed(self):
            return self.headers.get('Host')==f'{HOST}:{PORT}' and self.headers.get('Origin')==ORIGIN
        def headers_common(self,content_type='application/json'):
            self.send_header('Content-Type',content_type);self.send_header('Cache-Control','no-store')
            self.send_header('Access-Control-Allow-Origin',ORIGIN);self.send_header('Vary','Origin')
            self.send_header('X-Content-Type-Options','nosniff');self.send_header('Referrer-Policy','no-referrer')
        def reply(self,status,data):
            payload=json.dumps(data,ensure_ascii=False).encode('utf-8');self.send_response(status);self.headers_common('application/json; charset=utf-8');self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload)
        def do_OPTIONS(self):
            if not self.allowed():self.send_error(403);return
            self.send_response(204);self.headers_common();self.send_header('Access-Control-Allow-Methods','GET,POST,DELETE,OPTIONS');self.send_header('Access-Control-Allow-Headers','Authorization,Content-Type');self.send_header('Access-Control-Allow-Private-Network','true');self.end_headers()
        def do_POST(self):
            if not self.allowed():self.send_error(403);return
            if self.path not in ('/v1/pair','/v1/streams'):self.send_error(404);return
            try:
                length=int(self.headers.get('Content-Length','0'))
                if length<1 or length>8192:raise ValueError('Requisição inválida')
                data=json.loads(self.rfile.read(length));viewer=viewer_header(self.headers.get('Authorization'))
                value=relay.pair(data,viewer) if self.path=='/v1/pair' else relay.start(data.get('cameraId'),viewer,data.get('condominiumId'),data.get('quality','hd'))
                self.reply(200,value)
            except (ValueError,PermissionError,RuntimeError,json.JSONDecodeError,OSError) as e:self.reply(400,{'error':{'message':str(e)}})
        def do_GET(self):
            if not self.allowed():self.send_error(403);return
            if self.path=='/v1/health':self.reply(200,{'service':'nodeos-local-camera','version':1,'qualityModes':['sd','hd']});return
            match=re.fullmatch(r'/v1/streams/([A-Za-z0-9_-]{43})/(status|index\.m3u8|segment-\d{4,}\.ts)',self.path)
            if not match:self.send_error(404);return
            ticket,name=match.groups();status=relay.status(ticket)
            if status is None:self.send_error(404);return
            if name=='status':self.reply(200,status);return
            with relay.lock: item=relay.sessions.get(ticket); path=item['dir']/name if item else None
            try:
                if not path or not SAFE_FILE.fullmatch(name):raise FileNotFoundError()
                data=path.read_bytes()
            except (OSError,ValueError):self.send_error(404);return
            self.send_response(200);self.headers_common('application/vnd.apple.mpegurl' if name.endswith('.m3u8') else 'video/mp2t');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
        def do_DELETE(self):
            if not self.allowed():self.send_error(403);return
            match=re.fullmatch(r'/v1/streams/([A-Za-z0-9_-]{43})',self.path)
            if not match:self.send_error(404);return
            relay.stop(match.group(1));self.reply(200,{'stopped':True})
    return Handler


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--root',required=True);parser.add_argument('--ffmpeg',default='ffmpeg');args=parser.parse_args()
    relay=Relay(args.root,args.ffmpeg);server=ThreadingHTTPServer((HOST,PORT),make_handler(relay));server.daemon_threads=True
    def maintenance():
        while True:
            time.sleep(10);relay.sweep()
    threading.Thread(target=maintenance,daemon=True).start()
    try:server.serve_forever()
    finally:
        for ticket in list(relay.sessions):relay.stop(ticket)
        server.server_close()


if __name__=='__main__':main()
