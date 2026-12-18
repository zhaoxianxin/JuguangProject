#!/usr/bin/env python3
"""Isolated local MySQL/API launcher. Credentials stay in ignored .local/."""
from pathlib import Path
import argparse,json,os,secrets,shutil,subprocess,time,signal,sys
ROOT=Path(__file__).resolve().parents[1]; LOCAL=ROOT/'.local'; LOCAL.mkdir(exist_ok=True)
STATE=LOCAL/'processes.json'; ENV=LOCAL/'development.json'
def locate(env,candidates):
    p=os.environ.get(env)
    if p:return p
    for c in candidates:
        found=shutil.which(c) if '/' not in c else (c if Path(c).exists() else None)
        if found:return str(found)
    raise SystemExit('Missing tool: '+env)
MYSQL_HOME=Path(locate('MYSQL_HOME',['/Users/apple/flutter_ths_app/.tools/mysql-8.4.11-macos15-arm64','/opt/homebrew/opt/mysql@8.4']))
JAVA_HOME=locate('JAVA_HOME',['/Users/apple/Library/Java/JavaVirtualMachines/jbr-21.0.11/Contents/Home'])
MVN=locate('MAVEN',['mvn','/Users/apple/flutter_ths_app/.tools/apache-maven-3.9.9/bin/mvn'])
def credentials():
    if not ENV.exists():
        cfg={'DRAMA_LOCAL_MODE':'true','DRAMA_DB_URL':'jdbc:mysql://127.0.0.1:3307/ai_drama?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true','DRAMA_DB_USER':'juguang','DRAMA_DB_PASSWORD':secrets.token_urlsafe(24),'MYSQL_ROOT_PASSWORD':secrets.token_urlsafe(24),'DRAMA_SECRET':__import__('base64').b64encode(secrets.token_bytes(32)).decode(),'DRAMA_EDITOR_PASSWORD':secrets.token_urlsafe(18),'DRAMA_REVIEWER_PASSWORD':secrets.token_urlsafe(18),'DRAMA_OPERATOR_PASSWORD':secrets.token_urlsafe(18),'DRAMA_MEDIA_ROOT':str(LOCAL/'media'),'DRAMA_PUBLIC_URL':'http://127.0.0.1:8080','DRAMA_FFMPEG':locate('DRAMA_FFMPEG',['ffmpeg','/Users/apple/.hermes/tools/ffmpeg-9.0.1-darwin-arm64/ffmpeg'])}
        fd=os.open(ENV,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,'w') as f:json.dump(cfg,f,indent=2)
    return json.loads(ENV.read_text())
def state():return json.loads(STATE.read_text()) if STATE.exists() else {}
def alive(pid):
    try:os.kill(pid,0);return True
    except ProcessLookupError:return False
    except PermissionError:return True

def spawn(name,cmd,env=None):
    s=state()
    if name in s and alive(s[name]):return
    with (LOCAL/(name+'.log')).open('a') as log:
        p=subprocess.Popen(cmd,cwd=ROOT,stdout=log,stderr=log,env=env,start_new_session=True)
    s[name]=p.pid;STATE.write_text(json.dumps(s));print(name+' started, PID '+str(p.pid))
def mysql(sql,password=None):
    env=os.environ.copy()
    if password:env['MYSQL_PWD']=password
    return subprocess.run([str(MYSQL_HOME/'bin/mysql'),'--no-defaults','--socket='+str(LOCAL/'mysql.sock'),'-uroot'],input=sql,text=True,capture_output=True,env=env,check=True)
def start_db(cfg):
    data=LOCAL/'mysql-data'
    first=not (data/'mysql').exists()
    if first:subprocess.run([str(MYSQL_HOME/'bin/mysqld'),'--no-defaults','--initialize-insecure','--datadir='+str(data),'--log-error='+str(LOCAL/'mysql-init.log')],check=True)
    spawn('mysql',[str(MYSQL_HOME/'bin/mysqld'),'--no-defaults','--datadir='+str(data),'--socket='+str(LOCAL/'mysql.sock'),'--bind-address=127.0.0.1','--port=3307','--mysqlx=OFF','--pid-file='+str(LOCAL/'mysql.pid')])
    for _ in range(100):
        try:mysql('SELECT 1;',None if first else cfg['MYSQL_ROOT_PASSWORD']);break
        except subprocess.CalledProcessError:time.sleep(.2)
    else:raise SystemExit('MySQL not ready; see .local/mysql.log')
    if first:
        # Random token_urlsafe passwords contain no SQL quotes.
        sql="CREATE DATABASE ai_drama CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci; CREATE USER 'juguang'@'127.0.0.1' IDENTIFIED BY '"+cfg['DRAMA_DB_PASSWORD']+"'; GRANT ALL ON ai_drama.* TO 'juguang'@'127.0.0.1'; ALTER USER 'root'@'localhost' IDENTIFIED BY '"+cfg['MYSQL_ROOT_PASSWORD']+"';"
        mysql(sql)
def main():
    parser=argparse.ArgumentParser();parser.add_argument('action',choices=['start','restart','stop','status','build','db']);args=parser.parse_args()
    if args.action=='stop':
        for name,pid in reversed(list(state().items())):
            if alive(pid):os.killpg(pid,signal.SIGTERM);print(name+' stopped')
        STATE.write_text('{}');return
    if args.action=='status':
        print({name:('running' if alive(pid) else 'stopped') for name,pid in state().items()});return
    cfg=credentials()
    commerce_file=LOCAL/'commerce.json'
    commerce=json.loads(commerce_file.read_text()) if commerce_file.exists() else {}
    if not isinstance(commerce,dict) or any(not k.startswith('DRAMA_') or not isinstance(v,str) for k,v in commerce.items()):
        raise SystemExit('.local/commerce.json 必须为 DRAMA_ 开头配置项的字符串字典')
    env={**os.environ,**cfg,**commerce,'JAVA_HOME':JAVA_HOME}
    if args.action=='build':subprocess.run([MVN,'-B','-ntp','-Dmaven.repo.local='+str(ROOT/'.m2'),'-f','backend/pom.xml','verify'],env=env,check=True);return
    if args.action=='restart':
        s=state()
        for name in ['api','lan-media']:
            if name in s and alive(s[name]):os.killpg(s[name],signal.SIGTERM)
            s.pop(name,None)
        time.sleep(2);STATE.write_text(json.dumps(s))
    start_db(cfg)
    if args.action=='db':return
    if cfg.get('DRAMA_LOCAL_MODE')=='true' and not env.get('DRAMA_LAN_MEDIA_ORIGIN'):
        from lan_media_receiver import lan_address
        address=lan_address()
        if address:
            env['DRAMA_LAN_MEDIA_ORIGIN']='http://'+address+':8092'
            spawn('lan-media',[sys.executable,str(ROOT/'scripts/lan_media_receiver.py'),address])
    jars=list((ROOT/'backend/target').glob('juguang-api-*.jar'))
    if not jars:raise SystemExit('Build backend first with python3 scripts/dev.py build')
    import hashlib
    runtime=LOCAL/'runtime';runtime.mkdir(exist_ok=True)
    digest=hashlib.sha256(jars[0].read_bytes()).hexdigest()[:16]
    artifact=runtime/('juguang-api-'+digest+'.jar')
    if not artifact.exists():shutil.copy2(jars[0],artifact)
    spawn('api',[JAVA_HOME+'/bin/java','-jar',str(artifact)],env)
    import urllib.request
    for _ in range(200):
        try:
            with urllib.request.urlopen('http://127.0.0.1:8080/actuator/health',timeout=1) as response:
                if response.status==200:break
        except Exception:time.sleep(.25)
    else:raise SystemExit('API not ready; see .local/api.log')
    print('API http://127.0.0.1:8080; admin credentials: .local/development.json (private file)')
if __name__=='__main__':main()
