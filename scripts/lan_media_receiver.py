#!/usr/bin/env python3
"""Trusted-LAN, read-only relay for signed DLNA media URLs. Never forwards App/admin APIs."""
import argparse
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import ip_address, ip_network
import re
import subprocess
import socket
import sys

PRIVATE = tuple(map(ip_network, ['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','127.0.0.0/8']))
MEDIA = re.compile(r'/lan-media/[0-9]+/[A-Za-z0-9_-]{43}/[0-9]+/video\.mp4')

def private(address):
    try: return any(ip_address(address) in network for network in PRIVATE)
    except ValueError: return False

def lan_address():
    if sys.platform == 'darwin':
        for interface in ['en0','en1','en2']:
            result=subprocess.run(['/usr/sbin/ipconfig','getifaddr',interface],capture_output=True,text=True)
            value=result.stdout.strip()
            if private(value) and not value.startswith('127.'):return value
    try:
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as probe:
            probe.connect(('239.255.255.250',1900))
            value=probe.getsockname()[0]
            if private(value) and not value.startswith('127.'):return value
    except OSError: pass
    return None

class Receiver(BaseHTTPRequestHandler):
    def log_message(self,*args): pass  # Never log bearer-like media grants.
    def forward(self):
        if not MEDIA.fullmatch(self.path):return self.send_error(404)
        if not private(self.client_address[0]):return self.send_error(403)
        if self.headers.get('Host')!='%s:%s'%self.server.server_address:return self.send_error(403)
        if self.headers.get('Content-Length','0')!='0' or self.headers.get('Transfer-Encoding'):return self.send_error(400)
        connection=http.client.HTTPConnection('127.0.0.1',self.server.upstream_port,timeout=65)
        try:
            headers={key:self.headers[key] for key in ['Range','getcontentFeatures.dlna.org','transferMode.dlna.org'] if self.headers.get(key)}
            connection.request(self.command,self.path,headers=headers)
            response=connection.getresponse()
            self.send_response(response.status)
            for key in ['Content-Type','Content-Length','Content-Range','Accept-Ranges','Cache-Control','transferMode.dlna.org','contentFeatures.dlna.org']:
                if response.getheader(key):self.send_header(key,response.getheader(key))
            self.end_headers()
            if self.command!='HEAD':
                while chunk:=response.read(65536):self.wfile.write(chunk)
        except (ConnectionError,TimeoutError,OSError):self.close_connection=True
        finally:connection.close()
    do_GET=do_HEAD=forward

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('address')
    parser.add_argument('--port',type=int,default=8092)
    parser.add_argument('--upstream-port',type=int,default=8080)
    args=parser.parse_args()
    if not private(args.address):parser.error('仅支持本机私有 IPv4 地址')
    with ThreadingHTTPServer((args.address,args.port),Receiver) as server:
        server.upstream_port=args.upstream_port
        print(f'DLNA 媒体桥接 http://{args.address}:{args.port}；仅转发已授权媒体。',flush=True)
        server.serve_forever()

if __name__=='__main__':main()
