"""Called inside test_content_deletion.py's isolated database; never seeds the main schema."""
def run(sql,editor,reviewer,operator,guest):
    from urllib.parse import urlencode
    # Temporary tables belong to one CLI connection, so use a normal fixture table in this disposable schema.
    sql("CREATE TABLE paging_fixture(n INT PRIMARY KEY); INSERT INTO paging_fixture WITH RECURSIVE seq AS (SELECT 1 n UNION ALL SELECT n+1 FROM seq WHERE n<235) SELECT n FROM seq;")
    sql("""SET @editor=(SELECT id FROM admin_user WHERE username='editor');
INSERT INTO drama(title,title_norm,content_type,status,created_by) SELECT CONCAT('分页作品-',LPAD(n,3,'0')),CONCAT('分页作品-',LPAD(n,3,'0')),'HYBRID',IF(MOD(n,2)=0,'OFFLINE','DRAFT'),@editor FROM paging_fixture;
INSERT INTO content_revision(drama_id,revision_no,title,description,license_start,license_end,allowed_regions,ai_status,ai_disclosure_text,content_snapshot,created_by,content_type,category_ids,review_status)
 SELECT id,1,title,'分页测试','2026-01-01','2036-12-31',JSON_ARRAY('CN'),'NON_AI','内部测试',JSON_OBJECT(),@editor,'HYBRID',JSON_ARRAY(),IF(MOD(id,2)=0,'SUBMITTED','DRAFT') FROM drama WHERE title LIKE '分页作品-%';
INSERT INTO media_asset(kind,status,storage_key,sha256,size_bytes,mime_type,created_by,name,original_filename) SELECT 'LICENSE','READY',CONCAT('paging/',n),UNHEX(SHA2(CONCAT('paging',n),256)),1,'text/plain',@editor,CONCAT('分页素材-',n),CONCAT('file-',n,'.txt') FROM paging_fixture;
SET @asset=(SELECT MIN(id) FROM media_asset);
INSERT INTO media_task(asset_id,job_key,status,next_run_at) SELECT @asset,CONCAT('page-job-',n),'SUCCEEDED',UTC_TIMESTAMP(3) FROM paging_fixture;
INSERT INTO app_package(version_name,runtime_version,platform_key,archive_key,archive_sha256,archive_bytes,unpacked_bytes,created_by) SELECT CONCAT('paging-',n),'test-pagination','ios',CONCAT('test/',n),UNHEX(SHA2(CONCAT('zip',n),256)),1,1,@editor FROM paging_fixture;
INSERT INTO media_asset(kind,status,storage_key,sha256,size_bytes,mime_type,created_by,name) VALUES('AD_IMAGE','READY','paging/ad',UNHEX(SHA2('ad',256)),1,'image/png',@editor,'分页广告图');
SET @image=LAST_INSERT_ID();SET @drama=(SELECT MIN(id) FROM drama WHERE title LIKE '分页作品-%');
INSERT INTO home_popup(title,image_asset_id,status,starts_at,ends_at,created_by) SELECT CONCAT('分页广告-',n),@image,'DRAFT','2026-01-01','2036-12-31',@editor FROM paging_fixture;
INSERT INTO operation_slot(slot_type,title,drama_id,starts_at,ends_at,created_by) SELECT 'FEATURED',CONCAT('分页运营位-',n),@drama,'2026-01-01','2036-12-31',@editor FROM paging_fixture;
INSERT INTO admin_user(username,password_hash,status) SELECT CONCAT('page_',n),(SELECT password_hash FROM (SELECT password_hash FROM admin_user WHERE username='editor') hashes),'DISABLED' FROM paging_fixture;
INSERT INTO app_user(nickname) SELECT CONCAT('分页用户-',n) FROM paging_fixture;
SET @user=(SELECT MIN(id) FROM app_user);
INSERT INTO report(user_id,drama_id,reason,description) SELECT @user,@drama,'TEST',CONCAT('分页举报-',n) FROM paging_fixture;
INSERT INTO feedback(type,description) SELECT 'TEST',CONCAT('分页反馈-',n) FROM paging_fixture;
INSERT INTO deletion_request(user_id,reason) SELECT @user,CONCAT('分页注销-',n) FROM paging_fixture;
INSERT INTO audit_log(actor_id,actor_snapshot,action,target_type,target_id,request_id,result) SELECT @editor,JSON_OBJECT('id',@editor),'pagination.fixture','test',n,UUID(),'SUCCESS' FROM paging_fixture;
""")
    for endpoint in ['dramas','media-assets','media-tasks','app-packages','home-popups','operation-slots','admin-users','audit-logs','reports','feedback','deletion-requests','users']:
        path='/admin/v1/'+endpoint
        first=operator.request(path+'?page=1&pageSize=20')
        assert first['total']>=235,(endpoint,first['total'])
        assert len(first['items'])==20 and first['totalPages']>=12,endpoint
        second=operator.request(path+'?page=2&pageSize=20')
        assert not ({x['id'] for x in first['items']} & {x['id'] for x in second['items']}),endpoint
        last=operator.request(path+'?page=999999&pageSize=100')
        assert last['page']==last['totalPages'] and 0<len(last['items'])<=100,endpoint
        assert isinstance(operator.request(path),list),endpoint
    filtered=operator.request('/admin/v1/dramas?'+urlencode({'page':1,'pageSize':100,'q':'分页作品-0','status':'OFFLINE'}))
    assert filtered['total']>0 and all(x['status']=='OFFLINE' and '分页作品-0' in x['title'] for x in filtered['items'])
    review=reviewer.request('/admin/v1/dramas?page=1&pageSize=100&reviewStatus=SUBMITTED')
    assert all(x['reviewStatus']=='SUBMITTED' for x in review['items']) and review['total']>0
    empty=operator.request('/admin/v1/dramas?page=999&q=never-match-this-title')
    assert empty['items']==[] and empty['total']==0 and empty['page']==1 and empty['totalPages']==1
    for query in ['page=0','page=-1','pageSize=0','pageSize=101','page=bad','pageSize=bad']:
        operator.request('/admin/v1/dramas?'+query,status=400)
    guest.request('/admin/v1/audit-logs?page=1',status=401)
    editor.request('/admin/v1/audit-logs?page=1',status=403)
    print('PASS: 235+ rows per admin list, non-overlapping pages, full totals beyond old caps, page-size/last-page bounds, catalog filters, review queue, empty results, invalid input, RBAC and legacy array compatibility.',flush=True)
