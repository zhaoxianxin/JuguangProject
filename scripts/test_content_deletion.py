#!/usr/bin/env python3
"""Content deletion regression in an isolated temporary MySQL database and API.

Requires local MySQL and a freshly built backend JAR. Never publishes/deletes real works.
Optional --browser verifies the running admin UI via a proxy to this isolated API.
"""
from pathlib import Path
import argparse
import base64
import concurrent.futures
import json
import os
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.request
import uuid
from datetime import datetime, timezone, timedelta
import dev
from api_client import Client, ROOT


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--browser',action='store_true');parser.add_argument('--pagination',action='store_true');parser.add_argument('--packages',action='store_true');args=parser.parse_args()
    cfg=dev.credentials();suffix=uuid.uuid4().hex[:16]
    database='juguang_content_test_'+suffix;username='jc_test_'+suffix;password=secrets.token_urlsafe(24)
    def sql(statement):return dev.mysql(statement,cfg['MYSQL_ROOT_PASSWORD']).stdout
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    base='http://127.0.0.1:'+str(port)
    class TestClient(Client):
        def request(self,path,*a,**kw):return super().request(base+path if path.startswith('/') else path,*a,**kw)
    process=None
    try:
        sql(f"CREATE DATABASE `{database}` CHARACTER SET utf8mb4; CREATE USER '{username}'@'127.0.0.1' IDENTIFIED BY '{password}'; GRANT ALL ON `{database}`.* TO '{username}'@'127.0.0.1';")
        with tempfile.TemporaryDirectory(prefix='juguang-content-test-') as directory, (ROOT/'.local/content-delete-api.log').open('w') as log:
            env={**os.environ,**cfg,'DRAMA_DB_URL':cfg['DRAMA_DB_URL'].split('?')[0].rsplit('/',1)[0]+'/'+database+'?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true','DRAMA_DB_USER':username,'DRAMA_DB_PASSWORD':password,'DRAMA_API_PORT':str(port),'DRAMA_BIND':'127.0.0.1','DRAMA_MEDIA_ROOT':directory,'DRAMA_SECRET':base64.b64encode(secrets.token_bytes(32)).decode(),'DRAMA_PUBLIC_URL':base}
            jar=next((ROOT/'backend/target').glob('juguang-api-*.jar'))
            process=subprocess.Popen([dev.JAVA_HOME+'/bin/java','-jar',str(jar)],cwd=ROOT,env=env,stdout=log,stderr=log)
            for _ in range(160):
                if process.poll() is not None:raise RuntimeError('Isolated API exited; check .local/content-delete-api.log')
                try:
                    urllib.request.urlopen(base+'/actuator/health',timeout=1).close();break
                except Exception:time.sleep(.2)
            else:raise RuntimeError('Isolated API did not become ready')
            def test_sql(statement):return sql(f'USE `{database}`; '+statement)
            # Metadata-only fixtures: no real media, works, or production schema is modified.
            for kind in ['COVER','LICENSE','VIDEO']:
                test_sql(f"INSERT INTO media_asset(kind,status,storage_key,sha256,size_bytes,mime_type,duration_ms,created_by,name) SELECT '{kind}','READY','fixtures/{kind.lower()}',UNHEX(SHA2('{kind}',256)),1,'application/octet-stream',1000,id,'测试素材' FROM admin_user WHERE username='editor';")
            editor,reviewer,operator,guest=TestClient(),TestClient(),TestClient(),TestClient()
            editor.admin('editor');reviewer.admin('reviewer');operator.admin('operator')
            assets={x['kind']:x['id'] for x in editor.request('/admin/v1/media-assets')}
            body={'title':'删除回归测试','description':'隔离数据库中的测试作品','contentType':'HYBRID','coverAssetId':assets['COVER'],'licenseAssetId':assets['LICENSE'],'licenseStart':'2026-01-01T00:00:00Z','licenseEnd':'2036-12-31T00:00:00Z','aiStatus':'NON_AI','aiDisclosureText':'内部测试','serialStatus':'COMPLETED','categoryIds':[]}
            def row(id):return next(x for x in editor.request('/admin/v1/dramas') if x['id']==id)
            def create(stage='DRAFT',title=None):
                item=editor.request('/admin/v1/dramas',{**body,'title':title or '删除测试-'+stage})
                rid=item['revisionId'];did=item['id']
                revision=editor.request('/admin/v1/revisions/'+rid+'/episodes',{'episodeNo':1,'title':'第1集','assetId':assets['VIDEO']})
                item['episodeId']=revision['episodes'][0]['id']
                if stage in ['SUBMITTED','REJECTED','APPROVED','SCHEDULED','PUBLISHED','OFFLINE']:
                    revision=editor.request('/admin/v1/revisions/'+rid+'/submit',{'expectedVersion':revision['version']})
                if stage in ['REJECTED','APPROVED','SCHEDULED','PUBLISHED','OFFLINE']:
                    reviewer.request('/admin/v1/revisions/'+rid+'/review',{'expectedVersion':revision['version'],'decision':'REJECT' if stage=='REJECTED' else 'APPROVE','comment':'隔离回归测试'})
                if stage in ['PUBLISHED','OFFLINE','SCHEDULED']:
                    at=(datetime.now(timezone.utc)+timedelta(minutes=5)).isoformat() if stage=='SCHEDULED' else None
                    operator.request('/admin/v1/dramas/'+did+'/publish',{'revisionId':rid,'expectedVersion':0,'publishAt':at})
                if stage=='OFFLINE':operator.request('/admin/v1/dramas/'+did+'/offline',{'expectedVersion':row(did)['version'],'reason':'删除回归测试'})
                if stage=='ARCHIVED':test_sql(f"UPDATE drama SET status='ARCHIVED' WHERE id={int(did)}")
                return item
            def remove(item):editor.request('/admin/v1/dramas/'+item['id'],{'expectedVersion':row(item['id'])['version']},method='DELETE')
            def hidden(item):
                did,rid=item['id'],item['revisionId']
                assert not any(x['id']==did for x in editor.request('/admin/v1/dramas'))
                assert not any(x['id']==did for x in guest.request('/api/v1/feed')['items'])
                for client in [editor,reviewer]:client.request('/admin/v1/revisions/'+rid,status=404)
                guest.request('/api/v1/dramas/'+did,status=404);guest.request('/api/v1/dramas/'+did+'/episodes',status=404)
                guest.request('/api/v1/episodes/'+item['episodeId']+'/play-sessions',{'deviceId':'test'},status=404)
                editor.request('/admin/v1/dramas/'+did+'/revisions',{},status=404)
                editor.request('/admin/v1/revisions/'+rid,{'expectedVersion':0,'content':body},method='PATCH',status=404)
                editor.request('/admin/v1/revisions/'+rid+'/episodes',{'episodeNo':2,'title':'第2集','assetId':assets['VIDEO']},status=404)
                editor.request('/admin/v1/revisions/'+rid+'/episodes/'+item['episodeId'],{'expectedVersion':0},method='DELETE',status=404)
                editor.request('/admin/v1/revisions/'+rid+'/episodes/'+item['episodeId'],{'expectedVersion':0,'episodeNo':1,'title':'修改','assetId':assets['VIDEO']},method='PATCH',status=404)
                editor.request('/admin/v1/revisions/'+rid+'/submit',{'expectedVersion':0},status=404)
                reviewer.request('/admin/v1/revisions/'+rid+'/review',{'expectedVersion':0,'decision':'APPROVE','comment':'过期页面'},status=404)
                operator.request('/admin/v1/dramas/'+did+'/publish',{'revisionId':rid,'expectedVersion':0,'publishAt':None},status=404)
                operator.request('/admin/v1/dramas/'+did+'/publish',{'revisionId':rid,'expectedVersion':0,'publishAt':(datetime.now(timezone.utc)+timedelta(minutes=5)).isoformat()},status=404)
                operator.request('/admin/v1/dramas/'+did+'/offline',{'expectedVersion':0,'reason':'测试'},status=404)
                editor.request('/admin/v1/dramas/'+did,{'expectedVersion':0},method='DELETE',status=404)
                snapshot=test_sql(f"SELECT status,deleted_at IS NOT NULL deleted,live_revision_id IS NULL live_cleared,scheduled_revision_id IS NULL schedule_cleared,scheduled_publish_at IS NULL time_cleared FROM drama WHERE id={int(did)};")
                assert 'ARCHIVED\t1\t1\t1\t1' in snapshot
            for stage in ['DRAFT','SUBMITTED','REJECTED','APPROVED','SCHEDULED','OFFLINE','ARCHIVED']:
                item=create(stage);did=item['id']
                if stage=='DRAFT':
                    for denied in [guest,reviewer,operator]:denied.request('/admin/v1/dramas/'+did,{'expectedVersion':0},method='DELETE',status=401 if denied is guest else 403)
                remove(item);hidden(item)
            item=create('PUBLISHED');did=item['id'];before=row(did)
            editor.request('/admin/v1/dramas/'+did,{'expectedVersion':before['version']},method='DELETE',status=409)
            assert guest.request('/api/v1/dramas/'+did)['card']['id']==did
            operator.request('/admin/v1/dramas/'+did+'/offline',{'expectedVersion':before['version'],'reason':'先下架后删除'})
            editor.request('/admin/v1/dramas/'+did,{'expectedVersion':before['version']},method='DELETE',status=409)
            remove(item);hidden(item)
            # Publication and deletion race on the same parent row; exactly one succeeds.
            item=create('APPROVED');did=item['id']
            def race(client,path,payload,method):
                try:client.request(path,payload,method=method);return 200
                except AssertionError as error:
                    if 'received 404' in str(error):return 404
                    if 'received 409' in str(error):return 409
                    raise
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                deletion=pool.submit(race,editor,'/admin/v1/dramas/'+did,{'expectedVersion':0},'DELETE')
                publication=pool.submit(race,operator,'/admin/v1/dramas/'+did+'/publish',{'expectedVersion':0,'revisionId':item['revisionId'],'publishAt':None},'POST')
                results=[deletion.result(),publication.result()]
            assert results.count(200)==1,results
            current=[x for x in editor.request('/admin/v1/dramas') if x['id']==did]
            if current:
                assert current[0]['status']=='PUBLISHED'
                operator.request('/admin/v1/dramas/'+did+'/offline',{'expectedVersion':current[0]['version'],'reason':'清理竞态测试'})
                remove(item)
            hidden(item)
            assert operator.request('/admin/v1/metrics')['pendingReviews']==0
            assert any(x['action']=='catalog.delete' for x in operator.request('/admin/v1/audit-logs'))
            assert len(editor.request('/admin/v1/media-assets'))==3
            print('PASS: all unpublished states, RBAC, published/stale protection, deleted revision/episode/review/publish guards, schedule cancellation, public delivery, retained media/audit and publish-delete race.',flush=True)
            if args.packages:
                from test_app_packages import run as package_checks
                package_checks(TestClient)
                subprocess.run(['npx','playwright','test','tests/e2e/app-packages.spec.ts','--workers=1'],cwd=ROOT,env={**os.environ,'JUGUANG_TEST_API':base},check=True)
            if args.pagination:
                from test_admin_pagination import run as pagination_checks
                pagination_checks(test_sql,editor,reviewer,operator,guest)
            if args.browser:
                ui=create('SCHEDULED','内容库删除样式与操作验证');published=create('PUBLISHED','已上线作品保护验证')
                subprocess.run(['node',str(ROOT/'tests/content-deletion-browser.cjs')],cwd=ROOT,env={**os.environ,'JUGUANG_TEST_API':base,'JUGUANG_TEST_CONTENT':ui['id'],'JUGUANG_TEST_PUBLISHED':published['id']},check=True)
                hidden(ui)
    finally:
        if process and process.poll() is None:
            process.terminate()
            try:process.wait(timeout=10)
            except subprocess.TimeoutExpired:process.kill();process.wait()
        sql(f"DROP DATABASE IF EXISTS `{database}`; DROP USER IF EXISTS '{username}'@'127.0.0.1';")
        print('Isolated API, test database and test database user cleaned up.')


if __name__=='__main__':main()
