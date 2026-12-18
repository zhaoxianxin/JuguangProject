#!/usr/bin/env python3
"""Create an Android upload key once; passwords never appear in argv or logs."""
from pathlib import Path
import os,secrets,subprocess,shutil
ROOT=Path(__file__).resolve().parents[1]
def main():
 directory=ROOT/'.local/android-signing';directory.mkdir(parents=True,exist_ok=True);directory.chmod(0o700)
 props=ROOT/'.local/android-signing.properties';store=directory/'juguang-upload.p12';cert=directory/'juguang-upload.pem'
 java=Path(os.environ.get('JAVA_HOME','/Users/apple/Library/Java/JavaVirtualMachines/jbr-21.0.11/Contents/Home'))
 keytool=str(java/'bin/keytool') if (java/'bin/keytool').exists() else shutil.which('keytool')
 if not keytool:raise SystemExit('需要安装 Java 21 keytool')
 if not store.exists():
  if props.exists():raise SystemExit('签名配置已存在但密钥丢失，请恢复备份，禁止自动换签名')
  password=secrets.token_urlsafe(36);env={**os.environ,'JUGUANG_KEY_PASSWORD':password}
  subprocess.run([keytool,'-genkeypair','-keystore',str(store),'-storetype','PKCS12','-alias','juguang-upload','-keyalg','RSA','-keysize','4096','-validity','10000','-dname','CN=Juguang Android Upload, OU=Mobile, O=Juguang, C=CN','-storepass:env','JUGUANG_KEY_PASSWORD','-keypass:env','JUGUANG_KEY_PASSWORD'],env=env,check=True,capture_output=True)
  store.chmod(0o600)
  props.write_text(f'storeFile={store}\nstorePassword={password}\nkeyAlias=juguang-upload\nkeyPassword={password}\n');props.chmod(0o600)
 if not props.exists():raise SystemExit('密钥已存在，缺少签名配置，请恢复原配置，禁止覆盖密钥')
 values=dict(line.split('=',1) for line in props.read_text().splitlines() if '=' in line)
 env={**os.environ,'JUGUANG_KEY_PASSWORD':values['storePassword']}
 subprocess.run([keytool,'-exportcert','-rfc','-keystore',str(store),'-alias',values['keyAlias'],'-storepass:env','JUGUANG_KEY_PASSWORD','-file',str(cert)],env=env,check=True,capture_output=True)
 result=subprocess.run([keytool,'-list','-v','-keystore',str(store),'-alias',values['keyAlias'],'-storepass:env','JUGUANG_KEY_PASSWORD'],env=env,check=True,capture_output=True,text=True)
 fingerprints='\n'.join(line.strip() for line in result.stdout.splitlines() if 'SHA1:' in line or 'SHA256:' in line)
 (directory/'fingerprints.txt').write_text(f'Package: com.juguang.drama.app\nAlias: {values["keyAlias"]}\n{fingerprints}\n')
 print(f'Android 上传签名已配置：{store}\n公开证书：{cert}\n{fingerprints}\n请离线备份密钥和 .local/android-signing.properties；不要提交到 Git。')
if __name__=='__main__':main()
