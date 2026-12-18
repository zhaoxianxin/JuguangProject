from pathlib import Path
import json,urllib.request,urllib.error,http.cookiejar,uuid,hashlib,time
ROOT=Path(__file__).resolve().parents[1]
class Client:
 def __init__(self):
  self.jar=http.cookiejar.CookieJar();self.opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar));self.token=None
 def request(self,path,body=None,method=None,headers=None,status=200,raw=False):
  h={'Idempotency-Key':str(uuid.uuid4())}
  if self.token:h['Authorization']='Bearer '+self.token
  if isinstance(body,bytes):data=body;h['Content-Type']='application/octet-stream'
  elif body is not None:data=json.dumps(body).encode();h['Content-Type']='application/json'
  else:data=None
  h.update(headers or {})
  url=path if path.startswith('http') else 'http://127.0.0.1:8080'+path
  req=urllib.request.Request(url,data=data,method=method or ('POST' if body is not None else 'GET'),headers=h)
  try:
   res=self.opener.open(req,timeout=60);actual=res.status;content=res.read()
  except urllib.error.HTTPError as e:actual=e.code;content=e.read()
  assert actual==status,f'{req.method} {path.split("?")[0]}: expected {status}, received {actual}; '+content[:300].decode(errors='replace')
  if raw:return content
  if not content:return None
  decoded=json.loads(content)
  return decoded.get('data') if actual<400 else decoded
 def admin(self,role):
  cfg=json.loads((ROOT/'.local/development.json').read_text());data=self.request('/admin/v1/session',{'username':role,'password':cfg['DRAMA_'+role.upper()+'_PASSWORD']});self.token=data['accessToken'];self.refresh_token=data['refreshToken'];return {**data['user'],**data}
 def app(self,phone='19900000001'):
  device='python-integration';c=self.request('/api/v1/auth/sms/challenges',{'phone':phone,'purpose':'LOGIN','deviceId':device});d=self.request('/api/v1/auth/sms/login',{'phone':phone,'code':'123456','challengeId':c['challengeId'],'deviceId':device});self.token=d['accessToken'];return d
 def upload(self,path,purpose):
  data=Path(path).read_bytes();h=hashlib.sha256(data).hexdigest();u=self.request('/admin/v1/uploads',{'filename':Path(path).name,'sizeBytes':len(data),'sha256':h,'purpose':purpose});key='complete-'+u['uploadId']
  for i in range(u['totalParts']):
   part=data[i*u['chunkBytes']:(i+1)*u['chunkBytes']];self.request('/admin/v1/uploads/'+u['uploadId']+'/parts/'+str(i+1),part,method='PUT',headers={'X-Part-SHA256':hashlib.sha256(part).hexdigest()},status=204)
  accepted=self.request('/admin/v1/uploads/'+u['uploadId']+'/complete',{},headers={'Idempotency-Key':key},status=202)
  again=self.request('/admin/v1/uploads/'+u['uploadId']+'/complete',{},headers={'Idempotency-Key':key},status=202);assert accepted==again
  aid=accepted['assetId']
  for _ in range(180):
   assets=self.request('/admin/v1/media-assets');asset=next(x for x in assets if x['id']==aid)
   if asset['status']=='READY':return aid
   if asset['status']=='FAILED':raise AssertionError('Media processing failed; check task log')
   time.sleep(.5)
  raise AssertionError('Timed out waiting for media')
