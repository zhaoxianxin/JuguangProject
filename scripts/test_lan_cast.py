#!/usr/bin/env python3
"""DLNA renderer fixture + real native Swift transport + isolated MySQL/media authorization."""
import contextlib
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import threading
import time
import urllib.request
import urllib.error
import urllib.parse
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from api_client import Client, ROOT
from dev import JAVA_HOME, credentials, mysql
from seed_demo import seed
from lan_media_receiver import MEDIA, Receiver, lan_address

class Television(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def send(self,body):
        data=body.encode();self.send_response(200);self.send_header('Content-Type','text/xml; charset=utf-8');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
    def do_GET(self):
        self.send('''<root xmlns="urn:schemas-upnp-org:device-1-0"><device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType><friendlyName>客厅小米电视 · 协议测试</friendlyName><manufacturer>Xiaomi</manufacturer><modelName>DLNA Test</modelName><UDN>uuid:juguang-test-tv</UDN><serviceList><service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/control</controlURL></service></serviceList></device></root>''')
    def do_POST(self):
        if self.client_address[0] != self.server.server_address[0]:return self.send_error(403)
        body=ET.fromstring(self.rfile.read(int(self.headers['Content-Length'])))
        action=self.headers['SOAPACTION'].strip('"').split('#')[-1]
        values={x.tag.split('}')[-1]:x.text or '' for x in body.iter()}
        extra=''
        with self.server.lock:
            if action=='SetAVTransportURI':
                self.server.uri=values['CurrentURI']
                uri=urllib.parse.urlsplit(self.server.uri)
                if uri.scheme!='http' or uri.hostname!=self.server.server_address[0] or not MEDIA.fullmatch(uri.path):return self.send_error(400)
                request=urllib.request.Request(self.server.uri,headers={'Range':'bytes=0-15'})
                with urllib.request.urlopen(request) as response:
                    assert response.status==206 and b'ftyp' in response.read()
                self.server.fetched=True
            elif action=='Play':self.server.state='PLAYING'
            elif action=='Pause':self.server.state='PAUSED_PLAYBACK'
            elif action=='Stop':self.server.state='STOPPED'
            elif action=='Seek':self.server.position=values['Target']
            elif action=='GetTransportInfo':extra='<CurrentTransportState>'+self.server.state+'</CurrentTransportState>'
            elif action=='GetPositionInfo':extra='<TrackDuration>00:00:12</TrackDuration><RelTime>'+self.server.position+'</RelTime><TrackURI>'+self.server.uri.replace('&','&amp;')+'</TrackURI>'
        self.send('<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:'+action+'Response xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">'+extra+'</u:'+action+'Response></s:Body></s:Envelope>')

@contextlib.contextmanager
def renderer(address):
    server=ThreadingHTTPServer((address,0),Television)
    server.lock=threading.Lock();server.uri='';server.state='STOPPED';server.position='00:00:00';server.fetched=False
    threading.Thread(target=server.serve_forever,daemon=True).start()
    udp=socket.socket(socket.AF_INET,socket.SOCK_DGRAM,socket.IPPROTO_UDP)
    udp.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
    udp.bind(('',1900));udp.settimeout(.2)
    udp.setsockopt(socket.IPPROTO_IP,socket.IP_ADD_MEMBERSHIP,socket.inet_aton('239.255.255.250')+socket.inet_aton(address))
    udp.setsockopt(socket.IPPROTO_IP,socket.IP_MULTICAST_IF,socket.inet_aton(address))
    closed=threading.Event()
    def answer():
        while not closed.is_set():
            try:data,peer=udp.recvfrom(8192)
            except socket.timeout:continue
            except OSError:return
            if peer[0]!=address or not data.startswith(b'M-SEARCH'):continue
            message=f'HTTP/1.1 200 OK\r\nLOCATION: http://{address}:{server.server_port}/description.xml\r\nST: urn:schemas-upnp-org:device:MediaRenderer:1\r\nUSN: uuid:juguang-test-tv\r\n\r\n'.encode()
            udp.sendto(message,peer)
    thread=threading.Thread(target=answer,daemon=True);thread.start()
    try:yield server
    finally:closed.set();udp.close();thread.join(timeout=2);server.shutdown();server.server_close()

def verify(client,sql,address,bridge):
    viewer,other,guest=(client() for _ in range(3))
    uid=int(viewer.app('19900000091')['user']['id']);other.app('19900000092')
    drama=guest.request('/api/v1/feed')['items'][0]
    one,two=guest.request('/api/v1/dramas/'+drama['id']+'/episodes')['items']
    playback=viewer.request('/api/v1/episodes/'+one['id']+'/play-sessions',{'deviceId':'dlna-tests'})
    path='/api/v1/play-sessions/'+playback['playSessionId']+'/lan-cast'
    viewer.request(path,{'positionMs':0},status=403)
    sql(f'UPDATE app_user SET vip_until=UTC_TIMESTAMP()+INTERVAL 1 DAY WHERE id={uid}')
    grant=viewer.request(path,{'positionMs':2000,'autoNext':True})
    owner='/api/v1/lan-casts/'+grant['id']
    other.request(owner,status=404)
    before=viewer.request('/api/v1/me/credits?page=1&pageSize=10')['total']
    browser=viewer.request('/api/v1/play-sessions/'+playback['playSessionId']+'/cast',{'positionMs':0})
    assert viewer.request(owner)['id']==grant['id']
    parts=urllib.parse.urlsplit(grant['mediaUrl']).path.split('/')
    parts[-3]=('A' if parts[-3][0]!='A' else 'B')+parts[-3][1:]
    guest.request('/'.join(parts),status=403)
    with renderer(address) as television:
        executable=ROOT/'.local/verify-lan-cast'
        subprocess.run(['swiftc',str(ROOT/'apps/mobile/modules/juguang-debug-log/ios/JuguangLanCast.swift'),str(ROOT/'scripts/verify_lan_cast.swift'),'-o',str(executable)],check=True)
        subprocess.run([str(executable)],input=json.dumps({'mediaUrl':grant['mediaUrl']}),text=True,check=True)
        assert television.fetched
    guest.request('/admin/v1/app-packages',status=401)
    try:
        urllib.request.urlopen(f'http://{address}:{bridge.server_port}/admin/v1/app-packages')
        raise AssertionError('bridge exposed admin API')
    except urllib.error.HTTPError as error:assert error.code==404
    viewer.request(owner+'/pulse',{'episodeId':one['id'],'positionMs':999999},status=400)
    viewer.request(owner+'/pulse',{'episodeId':one['id'],'positionMs':5000})
    next=viewer.request(owner+'/next',{'episodeId':one['id']})
    assert next['episodeId']==two['id'] and not next['ended']
    assert viewer.request(owner+'/next',{'episodeId':one['id']})['episodeId']==two['id']
    guest.request('/lan-media/'+grant['mediaUrl'].split('/lan-media/',1)[1],status=410)
    end=viewer.request(owner+'/next',{'episodeId':two['id']})
    assert end['ended'] and end['endReason']=='SERIES_END'
    assert not viewer.request(owner+'/replay',{})['ended']
    assert viewer.request('/api/v1/me/credits?page=1&pageSize=10')['total']==before
    sql(f'UPDATE app_user SET vip_until=NULL WHERE id={uid}')
    guest.request('/lan-media/'+next['mediaUrl'].split('/lan-media/',1)[1],status=403)
    viewer.request(owner,method='DELETE')
    guest.request('/lan-media/'+next['mediaUrl'].split('/lan-media/',1)[1],status=404)
    sql(f'UPDATE app_user SET vip_until=UTC_TIMESTAMP()+INTERVAL 1 DAY WHERE id={uid}')
    assert viewer.request('/api/v1/casts/'+browser['id'])['connected']==False
    print('PASS DLNA grant/MP4 range streaming, TV native transport, ownership, old browser isolation, next episode, replay, revocation and no credit charges')

def main():
    address=lan_address()
    if not address:raise SystemExit('需要连接可信局域网后运行真实 SSDP 协议测试')
    cfg=credentials();schema='juguang_lan_test_'+secrets.token_hex(6);password=cfg['MYSQL_ROOT_PASSWORD']
    with socket.socket() as probe:probe.bind(('127.0.0.1',0));port=probe.getsockname()[1]
    origin=f'http://127.0.0.1:{port}'
    class Isolated(Client):
        def request(self,path,*args,**kwargs):return super().request(origin+path,*args,**kwargs)
    with ThreadingHTTPServer((address,0),Receiver) as bridge,tempfile.TemporaryDirectory() as tmp:
        bridge.upstream_port=port;threading.Thread(target=bridge.serve_forever,daemon=True).start()
        env={**os.environ,**cfg,'DRAMA_API_PORT':str(port),'DRAMA_BIND':'127.0.0.1','DRAMA_PUBLIC_URL':origin,
            'DRAMA_LAN_MEDIA_ORIGIN':f'http://{address}:{bridge.server_port}','DRAMA_MEDIA_ROOT':tmp+'/media',
            'DRAMA_DB_USER':'root','DRAMA_DB_PASSWORD':password,'DRAMA_DB_URL':f'jdbc:mysql://127.0.0.1:3307/{schema}?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true'}
        mysql('CREATE DATABASE '+schema+' CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci',password)
        try:
            with open(ROOT/'.local/lan-cast-test.log','w') as log:
                server=subprocess.Popen([JAVA_HOME+'/bin/java','-jar',str(ROOT/'backend/target/juguang-api-0.1.0.jar')],env=env,stdout=log,stderr=subprocess.STDOUT)
                try:
                    deadline=time.monotonic()+90
                    while time.monotonic()<deadline:
                        if server.poll() is not None:raise RuntimeError("测试服务异常退出，请查看 .local/lan-cast-test.log")
                        try:
                            with urllib.request.urlopen(origin+'/actuator/health',timeout=1):break
                        except OSError:time.sleep(.25)
                    else:raise RuntimeError('测试服务启动失败')
                    seed(Isolated,Path(tmp))
                    verify(Isolated,lambda query:mysql('USE '+schema+'; '+query,password),address,bridge)
                finally:server.terminate();server.wait(timeout=20)
        finally:mysql('DROP DATABASE '+schema,password);bridge.shutdown()

if __name__=='__main__':main()
