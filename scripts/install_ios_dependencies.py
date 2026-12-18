#!/usr/bin/env python3
"""Install iOS Pods using the exact OpenIAP version without cloning its full history."""
from pathlib import Path
import json,os,subprocess
ROOT=Path(__file__).resolve().parents[1]
def main():
 versions=json.loads((ROOT/'node_modules/expo-iap/openiap-versions.json').read_text());version=versions['apple']
 expected={'4.4.1':'efa43cad20ee7534d21d28cc453a35effe1274c5'}
 if version not in expected:raise SystemExit('OpenIAP 版本已变化，请先核对官方 tag 和此脚本的固定 revision')
 local=ROOT/'.local/vendor'/('openiap-'+version);local.parent.mkdir(parents=True,exist_ok=True)
 if not local.exists():subprocess.run(['git','-c','http.version=HTTP/1.1','clone','--depth','1','--filter=blob:none','--sparse','--branch',version,'https://github.com/hyodotdev/openiap.git',str(local)],check=True)
 commit=subprocess.check_output(['git','rev-parse','HEAD'],cwd=local,text=True).strip()
 if commit!=expected[version]:raise SystemExit('OpenIAP 源码 revision 不匹配，未继续安装')
 subprocess.run(['git','-c','http.version=HTTP/1.1','sparse-checkout','set','packages/apple','packages/conformance/apple'],cwd=local,check=True)
 developer=os.environ.get('DEVELOPER_DIR','/Users/apple/Downloads/Xcode.app/Contents/Developer')
 env={**os.environ,'DEVELOPER_DIR':developer,'OPENIAP_APPLE_PATH':str(local)}
 subprocess.run(['pod','install'],cwd=ROOT/'apps/mobile/ios',env=env,check=True)
 print('iOS 原生依赖已就绪，使用 Xcode 打开 apps/mobile/ios/app.xcworkspace。')
if __name__=='__main__':main()
