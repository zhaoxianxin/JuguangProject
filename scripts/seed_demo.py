#!/usr/bin/env python3
"""Generate original procedural demonstration media; publish through real APIs."""
from pathlib import Path
import json,math,zlib,struct,subprocess,datetime
from api_client import Client,ROOT

def cover(path,palette):
 w,h=540,810;pixels=bytearray()
 for y in range(h):
  pixels.append(0)
  for x in range(w):
   a=y/h;b=x/w;glow=max(0,1-math.hypot((b-.7)*1.4,(a-.25)*1.2));color=[int(c*(1-a*.5)+glow*t) for c,t in zip(palette,[65,48,62])]
   moon=(b-.68)**2+(a-.23)**2<.006
   mountain=a>.65+.05*math.sin(b*11)+.08*math.cos(b*6)
   foreground=a>.82+.07*math.sin(b*9+1)
   if moon:color=[213,205,220]
   if mountain:color=[int(v*.55) for v in color]
   if foreground:color=[int(v*.5) for v in color]
   pixels.extend(max(0,min(255,v)) for v in color)
 def chunk(kind,data):return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
 path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(bytes(pixels)))+chunk(b'IEND',b''))

def seed(client=Client, output=None):
 local=ROOT/'.local';output=output or local;assets=output/'demo';assets.mkdir(exist_ok=True)
 cfg=json.loads((local/'development.json').read_text());editor=client();editor.admin('editor');reviewer=client();reviewer.admin('reviewer');operator=client();operator.admin('operator')
 if any(x['title']=='星河来信 · 演示' for x in editor.request('/admin/v1/dramas')):
  print('Demo content already exists; no duplicate seed.');return
 video=assets/'original-demo.mp4'
 subprocess.run([cfg['DRAMA_FFMPEG'],'-nostdin','-y','-f','lavfi','-i','testsrc2=size=540x960:rate=24','-f','lavfi','-i','sine=frequency=440:sample_rate=44100','-t','12','-vf','hue=h=35*t:s=0.6','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','-shortest',str(video)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
 license=assets/'LICENSE.txt';license.write_text('This original procedural video and cover artwork are generated locally by this project solely for software testing. No third-party drama footage is included. Not AI generated content. Internal demonstration only.')
 license_id=editor.upload(license,'LICENSE');video_id=editor.upload(video,'VIDEO')
 titles=[('星河来信 · 演示',[46,54,82]),('落日之后 · 演示',[89,46,65]),('山海之间 · 演示',[54,70,61])]
 published=[]
 for i,(title,palette) in enumerate(titles):
  image=assets/('cover-'+str(i)+'.png');cover(image,palette);cid=editor.upload(image,'COVER')
  d=editor.request('/admin/v1/dramas',{'title':title,'description':'这是一部用于验证平台功能的原创程序化演示作品。包含自行生成的动态测试画面与音频，用于体验播放、选集、倍速、追剧和续播；不是真实剧情，也不是 AI 生成内容。','contentType':'HYBRID','coverAssetId':cid,'licenseAssetId':license_id,'licenseStart':'2026-01-01T00:00:00Z','licenseEnd':'2036-12-31T00:00:00Z','aiStatus':'NON_AI','aiDisclosureText':'原创程序化演示素材，非 AI 内容、非真实剧情','serialStatus':'COMPLETED','categoryIds':[str(i+1)]})
  for no in [1,2]:rev=editor.request('/admin/v1/revisions/'+d['revisionId']+'/episodes',{'episodeNo':no,'title':'光影片段 '+str(no),'assetId':video_id})
  rev=editor.request('/admin/v1/revisions/'+d['revisionId']+'/submit',{'expectedVersion':rev['version']})
  rev=reviewer.request('/admin/v1/revisions/'+d['revisionId']+'/review',{'expectedVersion':rev['version'],'decision':'APPROVE','comment':'原创内部测试素材、授权说明与内容一致，允许本地演示。'})
  operator.request('/admin/v1/dramas/'+d['id']+'/publish',{'revisionId':d['revisionId'],'expectedVersion':0,'publishAt':None})
  published.append(d['id'])
 (output/'demo-content.json').write_text(json.dumps({'dramaIds':published}))
 print('Published 3 original demonstration works / 6 episodes through upload, transcode, independent review and publish APIs.')
if __name__=='__main__':seed()
