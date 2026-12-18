#!/usr/bin/env python3
"""Real access expiry, refresh rotation, realm separation and public endpoint checks."""
from api_client import Client
import base64,json,time,uuid

def claims(token):
    return json.loads(base64.urlsafe_b64decode(token.split('.')[1]+'==='))

def main():
    admin=Client();a=admin.admin('editor');app=Client();b=app.app('1990000'+str(uuid.uuid4().int%10000).zfill(4))
    for data in (a,b):
        payload=claims(data['accessToken']);assert payload['exp']-payload['iat']==60
        assert 86395 <= data['refreshExpiresIn'] <= 86400
    anonymous=Client();anonymous.request('/api/v1/feed');anonymous.request('/api/v1/categories');anonymous.request('/admin/v1/me',status=401)
    cookie_only=Client();cookie_only.jar=admin.jar;cookie_only.request('/admin/v1/me',status=401)
    admin.request('/api/v1/me',status=401);app.request('/admin/v1/me',status=401)
    admin.request('/admin/v1/session/refresh',{'refreshToken':b['refreshToken']},status=401)
    app.request('/api/v1/auth/refresh',{'refreshToken':'unknown'},status=401)
    print('PASS: 60s/1day defaults, anonymous routes, Bearer required, app/admin isolation.',flush=True)
    delay=max(claims(a['accessToken'])['exp'],claims(b['accessToken'])['exp'])-time.time()+1
    time.sleep(max(0,delay))
    admin.request('/admin/v1/me',status=401);app.request('/api/v1/me',status=401)
    fresh=admin.request('/admin/v1/session/refresh',{'refreshToken':a['refreshToken']});admin.token=fresh['accessToken'];admin.request('/admin/v1/me')
    userfresh=app.request('/api/v1/auth/refresh',{'refreshToken':b['refreshToken']});app.token=userfresh['accessToken'];app.request('/api/v1/me')
    admin.request('/admin/v1/session/refresh',{'refreshToken':a['refreshToken']},status=401);admin.request('/admin/v1/me',status=401)
    app.request('/api/v1/auth/logout',{},status=204);app.request('/api/v1/auth/refresh',{'refreshToken':userfresh['refreshToken']},status=401)
    print('PASS: actual 60s expiry without skew, both realm refreshes, refresh replay revocation, logout invalidates refresh.',flush=True)
if __name__=='__main__': main()
