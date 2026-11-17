#!/usr/bin/env python3
"""Pull NodeOS's canonical inventory and reconcile only its managed cameras."""
import copy
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import yaml

ROOT=Path('/opt/frigate')
CONF=ROOT/'config/config.yml'
STATE=ROOT/'config/nodeos-sync-state.json'
MANAGED=re.compile(r'^nd_[0-9a-f]{32}$')
UUID=re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')

def run(args,timeout=20,**kwargs):
    return subprocess.run(args,check=True,capture_output=True,text=True,timeout=timeout,**kwargs)

def validate_manifest(value):
    if not isinstance(value,dict) or value.get('version')!=1 or not isinstance(value.get('cameras'),list):
        raise ValueError('INVALID_MANIFEST')
    if len(value['cameras'])>253*512:
        raise ValueError('INVENTORY_TOO_LARGE')
    seen=set()
    for c in value['cameras']:
        if not isinstance(c,dict):raise ValueError('INVALID_CAMERA')
        for key in ('id','tenantId','contextId','condominiumId','tunnelId'):
            if not UUID.fullmatch(c.get(key,'')):raise ValueError('INVALID_SCOPE')
        key=c.get('key','')
        if not MANAGED.fullmatch(key) or key!='nd_'+c['id'].replace('-','') or key in seen:
            raise ValueError('INVALID_CAMERA_KEY')
        seen.add(key)
        u=urllib.parse.urlsplit(c.get('rtsp',''))
        if u.scheme!='rtsp' or u.hostname!='10.0.0.119' or u.port!=8554 or u.username or u.password or u.query or u.fragment or u.path!='/vision_cam_'+c['id'].replace('-',''):
            raise ValueError('INVALID_MEDIA_SOURCE')
        if not isinstance(c.get('available'),bool):raise ValueError('INVALID_AVAILABILITY')
    return value

def camera_config(camera,width,height):
    if not (isinstance(width,int) and isinstance(height,int) and 16<=width<=8192 and 16<=height<=8192):
        raise ValueError('INVALID_VIDEO_DIMENSIONS')
    return {'ffmpeg':{'inputs':[{'path':camera['rtsp'],'input_args':'preset-rtsp-generic','roles':['detect']}]},
            'detect':{'enabled':True,'width':width,'height':height,'fps':5},
            'objects':{'track':['person','car','motorcycle']},
            'record':{'enabled':False},'snapshots':{'enabled':True,'retain':{'default':1}}}

def merge_config(current,state,manifest,probe):
    result=copy.deepcopy(current)
    result.setdefault('cameras',{})
    prior=set(state.get('managed',[]))
    if any(not MANAGED.fullmatch(k) for k in prior):raise ValueError('INVALID_OWNERSHIP_STATE')
    desired={c['key']:c for c in manifest['cameras']}
    for key in prior-desired.keys():result['cameras'].pop(key,None)
    managed=[]
    pending=[]
    for key,camera in desired.items():
        if key in result['cameras'] and key not in prior:raise ValueError('CAMERA_OWNERSHIP_CONFLICT')
        if key in prior and key in result['cameras']:
            result['cameras'][key]['ffmpeg']['inputs'][0]['path']=camera['rtsp']
            managed.append(key)
            continue
        if not camera['available']:
            pending.append({'id':camera['id'],'reason':'OFFLINE'})
            continue
        try:
            width,height=probe(camera['rtsp'])
            result['cameras'][key]=camera_config(camera,width,height)
            managed.append(key)
        except (subprocess.SubprocessError,ValueError,KeyError,IndexError,json.JSONDecodeError):
            pending.append({'id':camera['id'],'reason':'VIDEO_NOT_VERIFIED'})
    return result,{'managed':managed,'pending':pending,'cameras':manifest['cameras'],'generation':manifest.get('generation')}

def read_json(path,default):
    try:return json.loads(path.read_text())
    except FileNotFoundError:return copy.deepcopy(default)

def atomic(path,data):
    tmp=path.with_name(path.name+'.next')
    fd=os.open(tmp,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
    with os.fdopen(fd,'w') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp,path)

def probe(uri):
    r=run(['ffprobe','-v','error','-rtsp_transport','tcp','-select_streams','v:0','-show_entries','stream=width,height','-of','json',uri],timeout=12)
    stream=json.loads(r.stdout)['streams'][0]
    return stream['width'],stream['height']

def stats():
    with urllib.request.urlopen('http://127.0.0.1:5000/api/stats',timeout=3) as response:
        return json.load(response)

def wait_health(new_keys):
    for _ in range(40):
        try:
            health=run(['docker','inspect','frigate','--format','{{.State.Health.Status}}'],timeout=5).stdout.strip()
            cameras=stats().get('cameras',{})
            if health=='healthy' and all(cameras.get(k,{}).get('camera_fps',0)>0 for k in new_keys):return True
        except Exception:pass
        time.sleep(2)
    return False

def main():
    if len(sys.argv)>2 or (len(sys.argv)==2 and sys.argv[1]!='--check'):raise ValueError('INVALID_MODE')
    ssh=['ssh','-i','/etc/nodeos-vision/id_ed25519','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile=/etc/nodeos-vision/known_hosts','-o','ConnectTimeout=5','nodeos-vision@10.0.0.119']
    raw=run(ssh,timeout=12).stdout
    if len(raw)>2097152:raise ValueError('MANIFEST_TOO_LARGE')
    manifest=validate_manifest(json.loads(raw))
    if len(sys.argv)==2:
        print(json.dumps({'checkOnly':True,'registered':len(manifest['cameras']),'available':sum(c['available'] for c in manifest['cameras'])}))
        return
    state=read_json(STATE,{'managed':[]})
    current=yaml.safe_load(CONF.read_text())
    candidate,next_state=merge_config(current,state,manifest,probe)
    if candidate==current:
        atomic(STATE,json.dumps(next_state))
        print(json.dumps({'changed':False,'managed':len(next_state['managed']),'pending':len(next_state['pending'])}))
        return
    candidate_path=ROOT/'config/config.nodeos-candidate.yml'
    atomic(candidate_path,yaml.safe_dump(candidate,sort_keys=False))
    validate='from frigate.config import FrigateConfig; FrigateConfig.parse_yaml(open("/config/config.nodeos-candidate.yml").read())'
    run(['docker','exec','frigate','python3','-c',validate],timeout=30)
    backup=ROOT/'backups'/('nodeos-sync-'+time.strftime('%Y%m%dT%H%M%SZ',time.gmtime())+'.yml')
    atomic(backup,CONF.read_text())
    atomic(CONF,candidate_path.read_text())
    try:
        run(['docker','compose','-f',str(ROOT/'docker-compose.yml'),'restart','frigate'],timeout=50)
        new_keys=set(next_state['managed'])-set(state.get('managed',[]))
        if not wait_health(new_keys):raise RuntimeError('NEW_CONFIGURATION_NOT_HEALTHY')
    except Exception:
        atomic(CONF,backup.read_text())
        run(['docker','compose','-f',str(ROOT/'docker-compose.yml'),'restart','frigate'],timeout=50)
        raise RuntimeError('CONFIGURATION_REVERTED') from None
    atomic(STATE,json.dumps(next_state))
    print(json.dumps({'changed':True,'managed':len(next_state['managed']),'pending':len(next_state['pending'])}))

if __name__=='__main__':
    try:main()
    except Exception as error:
        # Never print connection URLs, credentials or remote command output.
        print(json.dumps({'error':str(error) if isinstance(error,(ValueError,RuntimeError)) else type(error).__name__}),file=sys.stderr)
        sys.exit(1)
