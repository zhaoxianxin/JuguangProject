#!/usr/bin/env python3
"""Real MySQL concurrency/ledger tests in a disposable schema; no fake payment API."""
from pathlib import Path
import json,os,secrets,subprocess
ROOT=Path(__file__).resolve().parents[1]
def main():
 cfg=json.loads((ROOT/'.local/development.json').read_text())
 db='juguang_commerce_test_'+secrets.token_hex(5)
 mysql='/Users/apple/flutter_ths_app/.tools/mysql-8.4.11-macos15-arm64/bin/mysql'
 sqlenv={**os.environ,'MYSQL_PWD':cfg['MYSQL_ROOT_PASSWORD']}
 def sql(query):
  subprocess.run([mysql,'--no-defaults','--socket='+str(ROOT/'.local/mysql.sock'),'-uroot','-e',query],env=sqlenv,check=True,capture_output=True)
 sql('CREATE DATABASE '+db+' CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci')
 try:
  env={**os.environ,**cfg,'JAVA_HOME':'/Users/apple/Library/Java/JavaVirtualMachines/jbr-21.0.11/Contents/Home','DRAMA_COMMERCE_TEST_DB_URL':f'jdbc:mysql://127.0.0.1:3307/{db}?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true','DRAMA_COMMERCE_TEST_DB_USER':'root','DRAMA_COMMERCE_TEST_DB_PASSWORD':cfg['MYSQL_ROOT_PASSWORD']}
  result=subprocess.run(['/Users/apple/flutter_ths_app/.tools/apache-maven-3.9.9/bin/mvn','-B','-ntp','-Dmaven.repo.local='+str(ROOT/'.m2'),'-f','backend/pom.xml','-Dtest=CommerceMysqlTest','test'],cwd=ROOT,env=env)
  if result.returncode:raise SystemExit(result.returncode)
 finally:sql('DROP DATABASE '+db)
 print('Commerce MySQL tests passed; disposable schema removed.')
if __name__=='__main__':main()
