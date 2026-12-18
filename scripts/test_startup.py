#!/usr/bin/env python3
"""Real MySQL/API startup-ad smoke check; removes its own campaigns and media afterwards."""
from api_client import Client, ROOT
from pathlib import Path
from datetime import datetime, timedelta, timezone
import json, subprocess

def main():
    cfg=json.loads((ROOT/'.local/development.json').read_text())
    fixture=ROOT/'.local/startup-test.gif'
    subprocess.run([cfg['DRAMA_FFMPEG'],'-v','error','-y','-loop','1','-i',str(ROOT/'apps/mobile/assets/startup/guide-1.png'),'-vf','scale=240:-1,hue=h=t*80','-t','1','-r','4',str(fixture)],check=True)
    editor=Client();editor.admin('editor')
    operator=Client();operator.admin('operator')
    public=Client();aid=None;pid=None
    now=datetime.now(timezone.utc)
    def stamp(t):return t.isoformat()
    body={'title':'自动验证-首页动图','imageAssetId':None,'dramaId':None,'status':'DRAFT','frequency':'DAILY','sortOrder':-2147483648,'startsAt':stamp(now-timedelta(minutes=1)),'endsAt':stamp(now+timedelta(minutes=5)),'expectedVersion':0}
    try:
        aid=editor.upload(fixture,'AD_IMAGE');body['imageAssetId']=aid
        asset=next(x for x in editor.request('/admin/v1/media-assets') if x['id']==aid)
        assert asset['mimeType']=='image/gif'
        data=editor.request('/admin/v1/media-assets/'+aid+'/preview',raw=True)
        assert data[:6] in [b'GIF87a',b'GIF89a']
        editor.request('/admin/v1/home-popups',body,status=403)
        pid=operator.request('/admin/v1/home-popups',body)['id']
        public.request('/api/v1/home-popup/'+pid+'/image',status=404)
        body.update(status='PUBLISHED',expectedVersion=1)
        operator.request('/admin/v1/home-popups/'+pid,body,method='PATCH')
        popup=public.request('/api/v1/home-popup');assert popup['id']==pid
        assert public.request(popup['imageUrl'],raw=True)[:3]==b'GIF'
        public.request('/admin/v1/home-popups',status=401)
        editor.request('/admin/v1/media-assets/'+aid,{'expectedVersion':1},method='DELETE',status=409)
        referenced=next(x for x in editor.request('/admin/v1/media-assets') if x['id']==aid)
        assert referenced['referenceCount']>=1
        operator.request('/admin/v1/home-popups/'+pid,body,method='PATCH',status=409)
        body.update(status='OFFLINE',expectedVersion=2)
        operator.request('/admin/v1/home-popups/'+pid,body,method='PATCH')
        public.request('/api/v1/home-popup/'+pid+'/image',status=404)
        body.update(status='PUBLISHED',expectedVersion=3,startsAt=stamp(now+timedelta(hours=1)),endsAt=stamp(now+timedelta(hours=2)))
        operator.request('/admin/v1/home-popups/'+pid,body,method='PATCH')
        current=public.request('/api/v1/home-popup');assert not current or current['id']!=pid
        public.request('/api/v1/home-popup/'+pid+'/image',status=404)
        for name in ['user-agreement','privacy-policy']:
            html=public.request('/legal/'+name+'.html',raw=True).decode()
            assert '<html lang="zh-CN">' in html and '剧光' in html
        print('PASS: GIF upload/preview, anonymous delivery, RBAC, schedules, withdrawal, stale version, referenced deletion and two legal HTMLs.')
    finally:
        if pid:
            row=next(x for x in operator.request('/admin/v1/home-popups') if x['id']==pid)
            operator.request('/admin/v1/home-popups/'+pid,{'expectedVersion':row['version']},method='DELETE',status=204)
        if aid:
            asset=next(x for x in editor.request('/admin/v1/media-assets') if x['id']==aid)
            editor.request('/admin/v1/media-assets/'+aid,{'expectedVersion':asset['version']},method='DELETE',status=204)

if __name__=='__main__':main()
