#!/usr/bin/env python3
"""Optional local-only TV bridge. Run with a specific private LAN address."""
import argparse
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import ip_address, ip_network
import re

PRIVATE = tuple(map(ip_network, ["192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12", "127.0.0.0/8"]))
GET = re.compile(r"/tv(?:/|/index\.html|/screen\.(?:css|js)|/hls\.light\.min\.js|/LICENSE|/api/stream/(?:[0-9]+/)?[\w-]+\.(?:m3u8|ts|mp4|vtt))?")
POST = re.compile(r"/tv/api/(?:pair|pulse|leave|next)")

class Receiver(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def forward(self):
        rule = GET if self.command == "GET" else POST
        if not rule.fullmatch(self.path):
            return self.send_error(404)
        if not any(ip_address(self.client_address[0]) in network for network in PRIVATE):
            return self.send_error(403)
        if self.headers.get("Host") != "%s:%s" % self.server.server_address:
            return self.send_error(403)
        if self.headers.get("Origin", "http://"+self.headers["Host"]) != "http://"+self.headers["Host"]:
            return self.send_error(403)
        size = self.headers.get("Content-Length","0")
        if not size.isdigit() or len(size)>5 or int(size)>1024 or self.headers.get("Transfer-Encoding"):
            return self.send_error(413)
        conn = http.client.HTTPConnection("127.0.0.1", 8080, timeout=12)
        try:
            headers = {k:self.headers[k] for k in ("Cookie","Content-Type","Range") if self.headers.get(k)}
            conn.request(self.command, self.path, self.rfile.read(int(size)), headers)
            result = conn.getresponse()
            self.send_response(result.status)
            for k in ("Set-Cookie","Location","Content-Type","Cache-Control","Content-Range","Accept-Ranges","Content-Length"):
                if result.getheader(k):
                    self.send_header(k,result.getheader(k))
            self.end_headers()
            while chunk := result.read(65536):
                self.wfile.write(chunk)
        except (ConnectionError,TimeoutError):
            self.close_connection=True
        finally:
            conn.close()

    do_GET = do_POST = forward

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("address",help="Mac 的局域网 IPv4 地址")
    parser.add_argument("--port",type=int,default=8091)
    args=parser.parse_args()
    if not any(ip_address(args.address) in network for network in PRIVATE):
        parser.error("仅支持绑定本机的私有 IPv4 地址")
    with ThreadingHTTPServer((args.address,args.port),Receiver) as server:
        print(f"仅限可信局域网调试。电视浏览器打开 http://{args.address}:{args.port}/tv/，Ctrl+C 关闭。",flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
