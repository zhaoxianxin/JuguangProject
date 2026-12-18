"""Focused checks for new scheduling, governance, operations and race behavior."""
import datetime,time,uuid,json,concurrent.futures
from api_client import Client,ROOT

def main():
 operator=Client();operator.admin('operator');editor=Client();editor.admin('editor');public=Client()
 work=operator.request('/admin/v1/dramas')[0];did=work['id']
 when=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(seconds=5)).isoformat()
 key=str(uuid.uuid4());body={'revisionId':work['revisionId'],'expectedVersion':work['version'],'publishAt':when}
 a=operator.request('/admin/v1/dramas/'+did+'/publish',body,headers={'Idempotency-Key':key});b=operator.request('/admin/v1/dramas/'+did+'/publish',body,headers={'Idempotency-Key':key});assert a==b and a['status']=='SCHEDULED'
 for _ in range(30):
  current=next(x for x in operator.request('/admin/v1/dramas') if x['id']==did)
  if current['version']==work['version']+2:break
  time.sleep(.5)
 else:raise AssertionError('Scheduled publication did not execute')
 slot={'title':'联调测试精选','slotType':'FEATURED','dramaId':did,'sortOrder':0,'startsAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'endsAt':(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=1)).isoformat(),'status':'PUBLISHED','expectedVersion':0}
 sid=operator.request('/admin/v1/operation-slots',slot)['id'];assert public.request('/api/v1/operations')[0]['id']==did
 operator.request('/admin/v1/operation-slots/'+sid,{**slot,'status':'OFFLINE'},method='PATCH')
 assert not any(x['id']==did for x in public.request('/api/v1/operations'))
 password=uuid.uuid4().hex;username='test_'+uuid.uuid4().hex[:8]
 aid=operator.request('/admin/v1/admin-users',{'username':username,'password':password,'roleCode':'editor'})['id']
 team=Client();login=team.request('/admin/v1/session',{'username':username,'password':password});team.token=login['accessToken'];team.request('/admin/v1/dramas');team.request('/admin/v1/metrics',status=403)
 operator.request('/admin/v1/admin-users/'+aid,{'roleCode':'reviewer','status':'DISABLED'},method='PATCH');team.request('/admin/v1/dramas',status=401)
 app=Client();tokens=app.app('1990000'+str(uuid.uuid4().int%10000).zfill(4));ep=public.request('/api/v1/dramas/'+did+'/episodes')['items'][0]['id'];play=app.request('/api/v1/episodes/'+ep+'/play-sessions',{'deviceId':'concurrency-test'})
 def write(seq):
  c=Client();c.token=tokens['accessToken'];return c.request('/api/v1/play-sessions/'+play['playSessionId']+'/progress',{'historyEpoch':play['historyEpoch'],'seq':seq,'positionMs':seq*500},method='PUT')
 with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:list(pool.map(write,[2,4,1,8,6,10,3,9,7,5]))
 assert app.request('/api/v1/me/history')['items'][0]['positionMs']==5000
 asset=editor.request('/admin/v1/media-assets');video=next(x for x in asset if x['kind']=='VIDEO' and x['status']=='READY')
 editor.request('/admin/v1/media-assets/'+video['id']+'/preview/index.m3u8',raw=True)
 public.request('/admin/v1/media-assets/'+video['id']+'/preview/index.m3u8',raw=True,status=401)
 report=app.request('/api/v1/reports',{'dramaId':did,'reason':'TEST','description':'Integration test report; no real content violation.'})
 operator.request('/admin/v1/reports/'+report['id'],{'resolution':'已确认属于内部联调测试。'},method='PATCH')
 request=app.request('/api/v1/me/deletion-requests',{'reason':'Integration test account cleanup'})
 app.request('/api/v1/me',status=401)
 operator.request('/admin/v1/deletion-requests/'+request['id'],{},method='PATCH')
 print('PASS: scheduled publication + idempotency, operations, admin account isolation/revocation, concurrent progress ordering, private review preview, support and account deletion.')
 (ROOT/'.local/extended-result.json').write_text(json.dumps({'result':'PASS','checks':['schedule','operations','governance','concurrent-progress','review-preview','support','deletion']},indent=2))
if __name__=='__main__':main()
