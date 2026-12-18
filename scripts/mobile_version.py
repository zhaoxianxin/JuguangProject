#!/usr/bin/env python3
"""Synchronize the shared RN/iOS/Android version and reserve one version per package."""
from contextlib import contextmanager
from pathlib import Path
import fcntl
import json
import os
import re
import tempfile

ROOT=Path(__file__).resolve().parents[1]
VERSION_FILE=Path('apps/mobile/config/version.json')
SOURCE_FILES=(VERSION_FILE,Path('apps/mobile/app.json'),Path('apps/mobile/android/app/build.gradle'),Path('apps/mobile/ios/app/Info.plist'),Path('apps/mobile/ios/app.xcodeproj/project.pbxproj'))
MAX_BUILD=2100000000


def validate(name,build):
    if not isinstance(name,str) or len(name)>64 or not re.fullmatch(r'(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)',name):
        raise ValueError('版本号需为三段数字，例如 1.0.1')
    if isinstance(build,bool) or not isinstance(build,int) or not 1<=build<=MAX_BUILD:
        raise ValueError('build 号需为 1—2100000000 的整数')
    return {'versionName':name,'formatVersion':build}


def read_version(root=ROOT):
    value=json.loads((Path(root)/VERSION_FILE).read_text())
    validate(value['versionName'],value['formatVersion'])
    if value.get('lastPackaged') is not None:
        previous=value['lastPackaged'];validate(previous['versionName'],previous['formatVersion'])
    return value


def atomic_write(path,data):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    mode=path.stat().st_mode & 0o777 if path.exists() else 0o644
    fd,name=tempfile.mkstemp(dir=path.parent,prefix='.version-',suffix='.tmp')
    try:
        with os.fdopen(fd,'wb') as stream:stream.write(data)
        os.chmod(name,mode);os.replace(name,path)
    finally:Path(name).unlink(missing_ok=True)


def sync_version(value,root=ROOT):
    root=Path(root);name=value['versionName'];build=value['formatVersion'];validate(name,build)
    # Prepare all edits before touching any file.
    content={VERSION_FILE:(json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode()}
    app_path=Path('apps/mobile/app.json');app=json.loads((root/app_path).read_text())
    app['expo']['version']=name;app['expo'].setdefault('ios',{})['buildNumber']=str(build);app['expo'].setdefault('android',{})['versionCode']=build
    content[app_path]=(json.dumps(app,ensure_ascii=False,indent=2)+'\n').encode()
    gradle_path=Path('apps/mobile/android/app/build.gradle');gradle=(root/gradle_path).read_text()
    gradle,n=re.subn(r'(?m)^(\s*versionCode\s+)\d+\s*$',lambda m:m[1]+str(build),gradle)
    if n!=1:raise ValueError('无法定位 Android versionCode')
    gradle,n=re.subn(r'(?m)^(\s*versionName\s+)"[^"]+"',lambda m:m[1]+'"'+name+'"',gradle)
    if n!=1:raise ValueError('无法定位 Android versionName')
    content[gradle_path]=gradle.encode()
    plist_path=Path('apps/mobile/ios/app/Info.plist');plist=(root/plist_path).read_text()
    for key,text in [('CFBundleShortVersionString',name),('CFBundleVersion',str(build))]:
        plist,n=re.subn(r'(<key>'+key+r'</key>\s*<string>)[^<]*(</string>)',lambda m:m[1]+text+m[2],plist)
        if n!=1:raise ValueError('无法定位 iOS '+key)
    content[plist_path]=plist.encode()
    project_path=Path('apps/mobile/ios/app.xcodeproj/project.pbxproj');project=(root/project_path).read_text()
    for key,text in [('MARKETING_VERSION',name),('CURRENT_PROJECT_VERSION',str(build))]:
        project,n=re.subn(r'('+key+r'\s*=\s*)[^;]+;',lambda m:m[1]+text+';',project)
        if n<2:raise ValueError('iOS Debug/Release 版本设置不完整')
    content[project_path]=project.encode()
    original={p:(root/p).read_bytes() for p in content}
    try:
        for path,data in content.items():atomic_write(root/path,data)
    except BaseException:
        for path,data in original.items():atomic_write(root/path,data)
        raise


def next_version(value,name=None,build=None):
    previous=value.get('lastPackaged')
    auto_name=value['versionName'];auto_build=value['formatVersion']
    if previous and (auto_name,auto_build)==(previous['versionName'],previous['formatVersion']):
        major,minor,patch=map(int,auto_name.split('.'));auto_name=f'{major}.{minor}.{patch+1}';auto_build+=1
    result=validate(name if name is not None else auto_name,build if build is not None else auto_build)
    if previous:
        if result['formatVersion']<=previous['formatVersion']:
            raise ValueError('新包 build 号必须大于上一次打包；重新上传请使用 --archive')
        if tuple(map(int,result['versionName'].split('.')))<tuple(map(int,previous['versionName'].split('.'))):
            raise ValueError('新包 versionName 不可低于上一次打包')
    return {**value,**result}


@contextmanager
def package_version(root=ROOT,name=None,build=None):
    root=Path(root);directory=root/'.local/app-packages';directory.mkdir(parents=True,exist_ok=True)
    with (directory/'.version.lock').open('a+') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:raise RuntimeError('已有打包任务正在使用版本号，请等待完成') from None
        snapshot={path:(root/path).read_bytes() for path in SOURCE_FILES}
        candidate=next_version(read_version(root),name,build)
        try:
            sync_version(candidate,root)
            yield candidate
            candidate['lastPackaged']=validate(candidate['versionName'],candidate['formatVersion'])
            atomic_write(root/VERSION_FILE,(json.dumps(candidate,ensure_ascii=False,indent=2)+'\n').encode())
        except BaseException:
            for path,data in snapshot.items():atomic_write(root/path,data)
            raise
        finally:fcntl.flock(lock,fcntl.LOCK_UN)


if __name__=='__main__':
    value=read_version();sync_version(value)
    following=next_version(value)
    print(f"已同步 RN / iOS / Android：{value['versionName']}({value['formatVersion']})")
    print(f"下次默认打包：{following['versionName']}({following['formatVersion']})")
