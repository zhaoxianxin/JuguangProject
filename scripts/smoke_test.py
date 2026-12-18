#!/usr/bin/env python3
"""MySQL-backed HTTP integration checks against the isolated local project server."""
import uuid,json,urllib.parse
from api_client import Client,ROOT

def main():
 public=Client();editor=Client();editor.admin('editor');reviewer=Client();reviewer.admin('reviewer');operator=Client();operator.admin('operator')
 feed=public.request('/api/v1/feed');assert len(feed['items'])>=3
 one=public.request('/api/v1/feed?limit=1');assert one['hasMore'];second=public.request('/api/v1/feed?limit=1&cursor='+urllib.parse.quote(one['nextCursor']));assert one['items'][0]['id']!=second['items'][0]['id']
 public.request('/api/v1/feed?cursor=tampered',status=400)
 public.request('/api/v1/feed?limit=999',status=400)
 did=feed['items'][0]['id'];episodes=public.request('/api/v1/dramas/'+did+'/episodes')['items'];eid=episodes[0]['id']
 assert len(episodes)==2
 editor.request('/admin/v1/metrics',status=403);public.request('/admin/v1/dramas',status=401)
 missing=Client();missing.jar=editor.jar;missing.opener=editor.opener;missing.request('/admin/v1/dramas',{},status=401)
 app=Client();phone='1990000'+str(uuid.uuid4().int%10000).zfill(4);tokens=app.app(phone)
 app.request('/admin/v1/dramas',status=401)
 user=app.request('/api/v1/me');assert user['id']==tokens['user']['id']
 key=str(uuid.uuid4());body={'deviceId':'smoke-player'}
 play=app.request('/api/v1/episodes/'+eid+'/play-sessions',body,headers={'Idempotency-Key':key})
 again=app.request('/api/v1/episodes/'+eid+'/play-sessions',body,headers={'Idempotency-Key':key});assert play==again
 app.request('/api/v1/episodes/'+eid+'/play-sessions',{'deviceId':'different'},headers={'Idempotency-Key':key},status=409)
 sid=play['playSessionId'];epoch=play['historyEpoch']
 for seq,pos in [(1,5000),(2,3000)]:assert app.request('/api/v1/play-sessions/'+sid+'/progress',{'historyEpoch':epoch,'seq':seq,'positionMs':pos},method='PUT')['accepted']
 assert not app.request('/api/v1/play-sessions/'+sid+'/progress',{'historyEpoch':epoch,'seq':1,'positionMs':5000},method='PUT')['accepted']
 assert app.request('/api/v1/me/history')['items'][0]['positionMs']==3000
 app.request('/api/v1/me/favorites/'+did,method='PUT',status=204);app.request('/api/v1/me/favorites/'+did,method='PUT',status=204);assert sum(x['id']==did for x in app.request('/api/v1/me/favorites')['items'])==1
 app.request('/api/v1/me/favorites/'+did,method='DELETE',status=204);app.request('/api/v1/me/favorites/'+did,method='DELETE',status=204)
 app.request('/api/v1/me/history',method='DELETE');assert app.request('/api/v1/me/history')['items']==[]
 assert app.request('/api/v1/play-sessions/'+sid+'/progress',{'historyEpoch':epoch,'seq':3,'positionMs':4000},method='PUT',status=409)['code']=='HISTORY_EPOCH_MISMATCH'
 guest=public.request('/api/v1/episodes/'+eid+'/play-sessions',{'deviceId':'guest'})
 public.request('/api/v1/play-sessions/'+guest['playSessionId']+'/renew',{},status=403)
 public.request('/api/v1/play-sessions/'+guest['playSessionId']+'/renew',{},headers={'X-Play-Session-Token':guest['sessionToken']})
 manifest=public.request(guest['manifestUrl'],raw=True).decode();assert '#EXTM3U' in manifest
 segment=urllib.parse.urljoin(guest['manifestUrl'],next(l for l in manifest.splitlines() if l and not l.startswith('#')))
 assert len(public.request(segment,raw=True))>100
 public.request(segment.replace('signature=','signature=bad'),raw=True,status=403)
 detail=next(x for x in operator.request('/admin/v1/dramas') if x['id']==did)
 # Reversible invalidation check; restore the same approved content revision.
 operator.request('/admin/v1/dramas/'+did+'/offline',{'expectedVersion':detail['version'],'reason':'Integration verification of immediate media invalidation'})
 public.request(segment,raw=True,status=404)
 public.request('/api/v1/episodes/'+eid+'/play-sessions',{'deviceId':'guest'},status=404)
 operator.request('/admin/v1/dramas/'+did+'/publish',{'revisionId':detail['revisionId'],'expectedVersion':detail['version']+1,'publishAt':None})
 new_tokens=app.request('/api/v1/auth/refresh',{'refreshToken':tokens['refreshToken']});app.token=new_tokens['accessToken']
 app.request('/api/v1/auth/refresh',{'refreshToken':tokens['refreshToken']},status=401)
 app.request('/api/v1/me',status=401)
 operator.request('/admin/v1/audit-logs')
 print('PASS: catalog pagination, auth, RBAC, Bearer, real HLS files, signature tampering, immediate offline invalidation, idempotency, rewind/seq, history epoch, favorites and refresh replay revocation.')
 report={'date':'2026-12-06','result':'PASS','suite':'HTTP + MySQL integration','covered':['catalog-pagination','RBAC','Bearer','HLS-playback','signed-segments','offline-invalidation','idempotency','progress-order','history-epoch','favorites','refresh-replay']}
 (ROOT/'.local/integration-result.json').write_text(json.dumps(report,indent=2))
if __name__=='__main__':main()
