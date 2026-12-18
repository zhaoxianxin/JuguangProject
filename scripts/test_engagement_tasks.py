"""Exercise task review, ownership, ranking and ledger writes in a throwaway MySQL database."""
import sys, base64, os, secrets, socket, subprocess, tempfile, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from api_client import Client, ROOT
from dev import JAVA_HOME, credentials, mysql
from seed_demo import seed

def verify(client,sql,tmp):
    editor,reviewer,other,guest,a,b=[client() for _ in range(6)]
    editor.admin('editor'); reviewer.admin('reviewer'); other.admin('operator')
    uid=int(a.app('19900000072')['user']['id']); b.app('19900000073')
    admin='/admin/v1/tasks'; live='/api/v1/tasks'; me='/api/v1/me/tasks'
    assert guest.request(live)==[]
    guest.request(me+'/checkin',{},status=401)
    reviewer.request(admin,{'title':'wrong role'},status=403)
    gif=tmp/'icon.gif'
    gif.write_bytes(base64.b64decode('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='))
    icon=editor.upload(gif,'AD_IMAGE')
    def draft(title,**fields):
        task=editor.request(admin,dict(title=title,iconId=icon,**fields))['id']
        editor.request(admin+'/'+task+'/submit',{'expectedVersion':1})
        return task
    def decision(actor,task,action='approve',version=2,status=200):
        return actor.request(admin+'/'+task+'/'+action,dict(expectedVersion=version,note='测试审核'),status=status)
    one=draft('默认签到'); two=draft('冲突')
    assert guest.request(live)==[]
    decision(editor,one,status=403);decision(other,one,status=403)
    def approve(task):
        try:decision(reviewer,task);return task
        except AssertionError as error:
            assert 'received 409' in str(error) and 'TASK_OVERLAP' in str(error),error
    with ThreadPoolExecutor(2) as pool: winners=list(filter(None,pool.map(approve,[one,two])))
    assert len(winners)==1
    first=winners[0]; rejected=two if first==one else one
    decision(reviewer,rejected,'reject')
    current=guest.request(live)[0]
    assert current['rules']['days']==7 and current['rules']['dailyPoints']==1 and current['rules']['completionPoints']==10 and not current['rules']['consecutive']
    assert guest.request(current['iconUrl'],raw=True)==gif.read_bytes()
    assert len(editor.request(admin+'?page=1&pageSize=10')['items'])==2
    def sign(_):return a.request(me+'/checkin',{})
    with ThreadPoolExecutor(5) as pool: assert len(list(filter(None,pool.map(sign,range(5)))))==1
    assert a.request('/api/v1/me/wallet')['balance']==101
    a.request(me+'/'+first+'/claim',{},status=409)
    decision(reviewer,first,'offline',3)
    rules=dict(days=2,dailyPoints=2,completionPoints=13,consecutive=True)
    second=draft('连续签到',rules=rules);decision(reviewer,second)
    assert sign(0)['daysDone']==1
    for gap,expected in [(2,1),(1,2)]:
        sql(f"UPDATE credit_ledger SET reference_key=CONCAT('task:day:{second}:',DATE_SUB(DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR),INTERVAL {gap} DAY)) WHERE user_id={uid} AND reference_key=CONCAT('task:day:{second}:',DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR)); UPDATE task_attendance SET sign_day=DATE_SUB(DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR),INTERVAL {gap} DAY) WHERE task_id={second} AND sign_day=DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR); UPDATE task_member SET last_day=DATE_SUB(DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR),INTERVAL {gap} DAY) WHERE task_id={second}")
        assert sign(0)['daysDone']==expected
    assert sign(0) is None
    decision(reviewer,second,'offline',3)
    b.request(live+'/'+second,status=404)
    def claim(_):return a.request(me+'/'+second+'/claim',{})
    with ThreadPoolExecutor(4) as pool: assert all(x['reward']==13 for x in pool.map(claim,range(4)))
    assert a.request('/api/v1/me/wallet')['balance']==120
    assert a.request(me+'/history?page=1&pageSize=10')['total']==2
    print('PASS reviewer separation, overlap race, GIF, daily deduplication, streak reset, historical claim and ledger',flush=True)
    rules=dict(categoryGoal=2,episodeGoal=2,secondsGoal=10,minPercent=100,participationPoints=3,tiers=[dict(through=1,points=50),dict(through=3,points=15)])
    video=draft('观看挑战',type='VIDEO',rules=rules);decision(reviewer,video)
    dramas=guest.request('/api/v1/feed')['items']
    def play(user,index):
        episode=guest.request('/api/v1/dramas/'+dramas[index]['id']+'/episodes')['items'][0]['id']
        session=user.request('/api/v1/episodes/'+episode+'/play-sessions',{'deviceId':'tester'})
        def report(seq,position):
            return user.request('/api/v1/play-sessions/'+session['playSessionId']+'/progress',dict(seq=seq,historyEpoch=session['historyEpoch'],positionMs=position),method='PUT')
        return report
    path=live+'/'+video
    report=play(a,0);assert report(1,3000)['accepted']
    assert not report(1,4000)['accepted']
    report(2,4000);play(a,0)(1,5000)
    v=a.request(path)
    assert (v['categories'],v['episodes'],v['watchMs'],v['score'])==(1,1,5000,5000),v
    play(b,0)(1,2000); play(a,1)(1,5000)
    v=a.request(path);assert v['completed'] and v['rank']==1 and v['score']==10000 and len(v['leaders'])==2,v
    assert b.request(path)['rank']==2
    sql(f"UPDATE engagement_task SET starts_at=UTC_TIMESTAMP()-INTERVAL 1 DAY,ends_at=UTC_TIMESTAMP()-INTERVAL 1 SECOND WHERE id={video}")
    assert not guest.request(live)
    for _ in range(45):
        if a.request(path)['settled']:break
        time.sleep(1)
    assert a.request(path)['reward']==50 and b.request(path)['reward']==3
    assert a.request('/api/v1/me/wallet')['balance']==170 and b.request('/api/v1/me/wallet')['balance']==103
    sql(f"UPDATE engagement_task SET settled_at=NULL WHERE id={video}")
    for _ in range(30):
        if a.request(path)['settled']:break
        time.sleep(1)
    assert a.request('/api/v1/me/wallet')['balance']==170
    print('PASS distinct views, duration, resume, live ranks, end-of-period settlement, participation and retry')

def main():
    cfg=credentials();schema='juguang_task_test_'+secrets.token_hex(6);password=cfg['MYSQL_ROOT_PASSWORD']
    with socket.socket() as probe:probe.bind(('127.0.0.1',0));port=probe.getsockname()[1]
    origin=f'http://127.0.0.1:{port}'
    class Isolated(Client):
        def request(self,path,*args,**kwargs):return super().request(origin+path,*args,**kwargs)
    with tempfile.TemporaryDirectory() as tmp:

        env={**os.environ,**cfg,'DRAMA_API_PORT':str(port),'DRAMA_BIND':'127.0.0.1','DRAMA_PUBLIC_URL':origin,
            'DRAMA_ACCESS_TOKEN_SECONDS':'600','DRAMA_MEDIA_ROOT':tmp+'/media',
            'DRAMA_DB_USER':'root','DRAMA_DB_PASSWORD':password,'DRAMA_DB_URL':f'jdbc:mysql://127.0.0.1:3307/{schema}?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true'}
        mysql('CREATE DATABASE '+schema+' CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci',password)
        try:
            with open(ROOT/'.local/engagement-test.log','w') as log:
                server=subprocess.Popen([JAVA_HOME+'/bin/java','-jar',str(ROOT/'backend/target/juguang-api-0.1.0.jar')],env=env,stdout=log,stderr=subprocess.STDOUT)
                try:
                    deadline=time.monotonic()+90
                    while time.monotonic()<deadline:
                        if server.poll() is not None:raise RuntimeError("测试服务异常退出，请查看 .local/engagement-test.log")
                        try:
                            with urllib.request.urlopen(origin+'/actuator/health',timeout=1):break
                        except OSError:time.sleep(.25)
                    else:raise RuntimeError('测试服务启动失败')
                    if '--ui' in sys.argv:
                        subprocess.run(['node_modules/.bin/playwright','test','tests/e2e/engagement.spec.ts','--workers=1','--trace','off'],env={**os.environ,'TASK_TEST_ORIGIN':origin},check=True)
                        return
                    seed(Isolated,Path(tmp))
                    verify(Isolated,lambda query:mysql('USE '+schema+'; '+query,password),Path(tmp))
                finally:server.terminate();server.wait(timeout=20)
        finally:mysql('DROP DATABASE '+schema,password)

if __name__=='__main__':main()
