#!/usr/bin/env python3
"""Local integration smoke test; uses a new local test account, never real store purchases."""
from pathlib import Path
import json,secrets,urllib.request,urllib.error,uuid
ROOT=Path(__file__).resolve().parents[1]
def main():
 cfg=json.loads((ROOT/'.local/development.json').read_text());base='http://127.0.0.1:8080'
 def request(path,method='GET',body=None,token=None,expected=200):
  headers={'Content-Type':'application/json','Idempotency-Key':str(uuid.uuid4())}
  if token:headers['Authorization']='Bearer '+token
  req=urllib.request.Request(base+path,data=json.dumps(body).encode() if body is not None else None,headers=headers,method=method)
  try:
   with urllib.request.urlopen(req,timeout=25) as r:status=r.status;raw=r.read()
  except urllib.error.HTTPError as e:status=e.code;raw=e.read()
  assert status==expected,f'{method} {path}: expected {expected}, got {status}'
  parsed=json.loads(raw) if raw else {};return parsed.get('data',parsed)
 request('/api/v1/me/wallet',expected=401)
 for platform in ['APPLE','GOOGLE']:assert isinstance(request('/api/v1/store/products?platform='+platform),list)
 editor=request('/admin/v1/session','POST',{'username':'editor','password':cfg['DRAMA_EDITOR_PASSWORD']})
 assert 'commerce:write' in editor['user']['permissions']
 products=request('/admin/v1/store/products?page=1&pageSize=10',token=editor['accessToken'])
 assert products['pageSize']==10 and len(products['items'])>=2
 reviewer=request('/admin/v1/session','POST',{'username':'reviewer','password':cfg['DRAMA_REVIEWER_PASSWORD']})
 row=products['items'][0]
 draft={'code':row['code'],'name':row['name'],'kind':row['kind'],'priceUsd':row['price_usd'],'credits':row['credits'],'appleProductId':row['apple_product_id'],'googleProductId':row['google_product_id'],'googleBasePlanId':row['google_base_plan_id'],'enabled':bool(row['enabled']),'expectedVersion':row['version']}
 request('/admin/v1/store/products/'+row['id'],'PATCH',draft,reviewer['accessToken'],403)
 device='commerce-smoke-'+str(uuid.uuid4())
 for _ in range(5):
  phone='1990000'+str(secrets.randbelow(10000)).zfill(4)
  challenge=request('/api/v1/auth/sms/challenges','POST',{'phone':phone,'deviceId':device,'purpose':'LOGIN'})
  session=request('/api/v1/auth/sms/login','POST',{'challengeId':challenge['challengeId'],'phone':phone,'deviceId':device,'code':'123456'})
  token=session['accessToken'];wallet=request('/api/v1/me/wallet',token=token)
  if wallet['balance']==100:break
 else:raise AssertionError('Could not allocate fresh local test account')
 request('/api/v1/me','PATCH',{'nickname':'商店接口验证'},token)
 paid=None;free=None
 for drama in request('/api/v1/feed')['items']:
  for episode in request('/api/v1/dramas/'+drama['id']+'/episodes')['items']:
   if episode['isFree']:free=episode
   elif episode['creditCost']<=100:paid=episode
  if paid and free:break
 assert paid and free,'Need published free/paid sample episodes'
 request('/api/v1/episodes/'+free['id']+'/play-sessions','POST',{'deviceId':device})
 request('/api/v1/episodes/'+paid['id']+'/play-sessions','POST',{'deviceId':device},expected=401)
 request('/api/v1/episodes/'+paid['id']+'/play-sessions','POST',{'deviceId':device},token,402)
 for _ in range(2):request('/api/v1/episodes/'+paid['id']+'/unlock','POST',{},token)
 assert request('/api/v1/me/wallet',token=token)['balance']==100-paid['creditCost']
 request('/api/v1/episodes/'+paid['id']+'/play-sessions','POST',{'deviceId':device},token)
 request('/api/v1/store/purchases/verify','POST',{'platform':'APPLE','productId':'id2','proof':'forged.transaction.proof'},token,422)
 assert request('/api/v1/me/wallet',token=token)['balance']==100-paid['creditCost']
 assert request('/api/v1/me/credits?page=1&pageSize=10',token=token)['total']==2
 request('/api/v1/auth/logout','POST',{},token,204)
 for session in [editor,reviewer]:request('/admin/v1/session','DELETE',token=session['accessToken'],expected=204)
 print('PASS: anonymous access, admin permissions/pagination, signup 100, paid playback gate, idempotent unlock, forged proof rejection, wallet ledger.')
if __name__=='__main__':main()
