#!/usr/bin/env python3
"""Build native RN OTA artifacts, archive, upload as editor, optionally submit for review."""
from pathlib import Path
import argparse
import getpass
import hashlib
import json
import mimetypes
import os
import re
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile
from mobile_version import package_version, validate as validate_version

ROOT = Path(__file__).resolve().parents[1]
MAX_ARCHIVE = 100 * 1024 * 1024
MAX_FILE = 64 * 1024 * 1024
MAX_TOTAL = 300 * 1024 * 1024


def build_archive(export_dir, destination, config, version, notes="", platforms=("ios", "android"), expo_config=None, build_number=1):
    """No URLs or credentials are embedded; server generates the public update manifest."""
    validate_version(version,build_number)
    if len(notes) > 4000:
        raise ValueError("更新说明不可超过 4000 字")
    export_dir = Path(export_dir).resolve()
    metadata = json.loads((export_dir / "metadata.json").read_text())["fileMetadata"]
    files = {}
    total = 0

    def asset(relative, extension, launch=False):
        nonlocal total
        path = (export_dir / relative).resolve()
        if not path.is_relative_to(export_dir) or not path.is_file():
            raise ValueError("导出资源缺失或路径不合法: " + relative)
        if path.stat().st_size > MAX_FILE:
            raise ValueError("单个更新资源不可超过 64 MiB")
        data = path.read_bytes()
        sha = hashlib.sha256(data).hexdigest()
        if sha not in files:
            files[sha] = data
            total += len(data)
        if total > MAX_TOTAL:
            raise ValueError("资源总大小不可超过 300 MiB")
        return {"sha256": sha, "key": hashlib.md5(data).hexdigest(), "fileExtension": "." + extension,
                "contentType": "application/javascript" if launch else mimetypes.guess_type("x." + extension)[0] or "application/octet-stream"}

    content = {}
    for platform in platforms:
        p = metadata[platform]
        launch = asset(p["bundle"], "bundle", True)
        assets = {}
        for item in p["assets"]:
            x = asset(item["path"], item["ext"])
            if x["key"] != launch["key"]:
                assets[x["key"]] = x
        content[platform] = {"launchAsset": launch, "assets": list(assets.values())}
    public=dict(expo_config or {"version":version,"ios":{"buildNumber":str(build_number)},"android":{"versionCode":build_number}})
    if public.get("version")!=version:raise ValueError("导出配置 version 与 versionName 不一致")
    if "ios" in platforms and public.get("ios",{}).get("buildNumber")!=str(build_number):raise ValueError("导出配置 iOS buildNumber 与 formatVersion 不一致")
    if "android" in platforms and public.get("android",{}).get("versionCode")!=build_number:raise ValueError("导出配置 Android versionCode 与 formatVersion 不一致")
    snapshot=export_dir/'app-version.json'
    if snapshot.exists():
        saved=json.loads(snapshot.read_text())
        if (saved.get('versionName'),saved.get('formatVersion'),saved.get('runtimeVersion'))!=(version,build_number,config['nativeRuntimeVersion']):
            raise ValueError("已有导出产物的版本快照不匹配，不能给旧 RN 代码套用新版本号")
    manifest = {"schemaVersion":1,"formatVersion":build_number,"versionName":version,"runtimeVersion":config["nativeRuntimeVersion"],
                "notes":notes,"platforms":content,"expoConfig":public}
    if len(files) > 2000:
        raise ValueError("更新包资源数量不可超过 2000")
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=destination.parent, suffix=".zip.tmp")
    os.close(fd)
    temporary = Path(name)
    try:
        with zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
            archive.writestr("package.json", json.dumps(manifest, ensure_ascii=False, separators=(",", ":")))
            for sha, data in sorted(files.items()):
                archive.writestr("files/" + sha, data)
        if temporary.stat().st_size > MAX_ARCHIVE:
            raise ValueError("压缩包不可超过 100 MiB")
        os.replace(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)
    return manifest


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # Never forward credentials to a redirected origin.


class AdminClient:
    def __init__(self, server, access=None, refresh=None):
        parsed = urllib.parse.urlsplit(server)
        if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ("", "/"):
            raise ValueError("--server 需要完整的服务源地址，例如 http://127.0.0.1:8080")
        self.server = server.rstrip("/")
        self.access = access
        self.refresh = refresh
        self.opener = urllib.request.build_opener(NoRedirect())

    def request(self, path, body=None, method=None, headers=None, anonymous=False, retry=True):
        h = dict(headers or {})
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
            h["Content-Type"] = "application/json"
        if self.access and not anonymous:
            h["Authorization"] = "Bearer " + self.access
        request = urllib.request.Request(self.server + "/admin/v1" + path, data=body, headers=h, method=method or ("POST" if body is not None else "GET"))
        try:
            with self.opener.open(request, timeout=120) as response:
                raw = response.read()
                return json.loads(raw)["data"] if raw else None
        except urllib.error.HTTPError as error:
            if error.code == 401 and not anonymous and retry and self.refresh:
                tokens = self.request("/session/refresh", {"refreshToken": self.refresh}, anonymous=True, retry=False)
                self.access, self.refresh = tokens["accessToken"], tokens["refreshToken"]
                return self.request(path, body, method, headers=h, retry=False)
            try:
                message = json.loads(error.read()).get("message", "请求失败")
            except (ValueError, UnicodeError):
                message = "服务未返回有效接口响应"
            if error.code == 401:
                self.access = self.refresh = None
            raise RuntimeError(f"HTTP {error.code}: {message}") from None
        except urllib.error.URLError:
            raise RuntimeError("无法连接后端服务，请检查 --server 地址及服务状态") from None

    def login(self, username, password):
        tokens = self.request("/session", {"username": username, "password": password}, anonymous=True)
        self.access, self.refresh = tokens["accessToken"], tokens["refreshToken"]

    def upload(self, archive):
        data = Path(archive).read_bytes()
        if len(data) > MAX_ARCHIVE:
            raise ValueError("更新包不可超过 100 MiB")
        return self.request("/app-packages", data, headers={"Content-Type": "application/zip", "X-Package-SHA256": hashlib.sha256(data).hexdigest(), "Idempotency-Key": str(uuid.uuid4())})


def public_expo_config():
    code="const {getConfig}=require('expo/config');process.stdout.write(JSON.stringify(getConfig('apps/mobile',{isPublicConfig:true,skipPlugins:true}).exp));"
    return json.loads(subprocess.check_output(["node","-e",code],cwd=ROOT,text=True,env={**os.environ,"EXPO_OFFLINE":"1"}))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--server",help="后端源地址，默认 runtime.json 的 apiOrigin")
    parser.add_argument("--version","--version-name",dest="version",help="指定三段版本号，默认每次末位 +1")
    parser.add_argument("--build",type=int,help="指定 build 号，默认每次 +1")
    parser.add_argument("--notes",default="",help="更新说明，最多 4000 字")
    parser.add_argument("--platform",choices=["all","ios","android"],default="all")
    parser.add_argument("--export-dir",type=Path,help="重新归档已有导出目录，保留 app-version.json 中的版本")
    parser.add_argument("--archive",type=Path,help="上传现成 ZIP，保留包内版本，不递增")
    parser.add_argument("--output",type=Path,help="ZIP 输出路径")
    parser.add_argument("--build-only",action="store_true",help="仅打包，不上传")
    parser.add_argument("--submit",action="store_true",help="上传后提交审核，不会自动上架")
    parser.add_argument("--username",default=os.environ.get("DRAMA_PUBLISH_USER","editor"))
    args=parser.parse_args()
    if args.build_only and args.submit:parser.error("--build-only 和 --submit 不能同时使用")
    if args.archive and (args.export_dir or args.version or args.build is not None):parser.error("--archive 保留包内版本，不能与导出目录或版本覆盖参数同时使用")
    if len(args.notes)>4000:raise ValueError("更新说明不可超过 4000 字")
    config=json.loads((ROOT/"apps/mobile/config/runtime.json").read_text())
    platforms=("ios","android") if args.platform=="all" else (args.platform,)
    archive=args.archive
    if archive is None and args.export_dir is not None:
        snapshot=args.export_dir/'app-version.json'
        if not snapshot.is_file():raise ValueError("导出目录缺少 app-version.json，请先使用 npm run app:package 导出带版本快照的 RN 产物")
        saved=json.loads(snapshot.read_text());name=saved['versionName'];build=saved['formatVersion'];validate_version(name,build)
        if (args.version is not None and args.version!=name) or (args.build is not None and args.build!=build):raise ValueError("重新归档不能修改已有 RN 代码的版本，请重新导出")
        archive=args.output or ROOT/'.local/app-packages'/f'{name}-build{build}.zip'
        build_archive(args.export_dir,archive,{'nativeRuntimeVersion':saved['runtimeVersion']},name,args.notes,platforms,saved['expoConfig'],build_number=build)
    elif archive is None:
        with package_version(ROOT,args.version,args.build) as version:
            name=version['versionName'];build=version['formatVersion'];stem=f'{name}-build{build}'
            export_dir=ROOT/'.local/app-packages/exports'/stem
            command=[str(ROOT/'node_modules/.bin/expo'),'export']
            for platform in platforms:command.extend(['--platform',platform])
            command.extend(['--output-dir',str(export_dir.resolve())])
            print(f'正在打包 RN / iOS / Android 统一版本：{name}({build})',flush=True)
            subprocess.run(command,cwd=ROOT/'apps/mobile',check=True,env={**os.environ,'EXPO_NO_TELEMETRY':'1','EXPO_OFFLINE':'1'})
            public=public_expo_config()
            saved={'schemaVersion':1,'versionName':name,'formatVersion':build,'runtimeVersion':config['nativeRuntimeVersion'],'expoConfig':public}
            (export_dir/'app-version.json').write_text(json.dumps(saved,ensure_ascii=False,indent=2)+'\n')
            archive=args.output or ROOT/'.local/app-packages'/(stem+'.zip')
            build_archive(export_dir,archive,config,name,args.notes,platforms,public,build_number=build)
    print('更新包: '+str(archive.resolve()),flush=True)
    if args.build_only:return
    client = AdminClient(args.server or config["apiOrigin"], os.environ.get("DRAMA_PUBLISH_ACCESS_TOKEN"), os.environ.get("DRAMA_PUBLISH_REFRESH_TOKEN"))
    if not client.access:
        password = os.environ.get("DRAMA_PUBLISH_PASSWORD")
        # Only reuse local development credentials for the known local API, never for remote hosts.
        local = ROOT / ".local/development.json"
        if not password and client.server == "http://127.0.0.1:8080" and local.exists() and args.username == "editor":
            password = json.loads(local.read_text()).get("DRAMA_EDITOR_PASSWORD")
        if not password:
            password = getpass.getpass(args.username + " 密码: ")
        client.login(args.username, password)
    result = client.upload(archive)
    package = client.request("/app-packages/" + result["id"])
    if args.submit and package["status"] in ("DRAFT", "REJECTED"):
        client.request("/app-packages/" + result["id"] + "/submit", {"expectedVersion": package["version"]})
        package["status"] = "SUBMITTED"
    elif args.submit and package["status"] == "OFFLINE":
        raise RuntimeError("此包已下架，请导出新版本后重新提交审核")
    print(f"更新包 #{result['id']} · {package['versionName']}({package.get('formatVersion',1)}) · {package['status']}")
    messages = {"SUBMITTED": "已提交审核，等待 reviewer 审核并上架。", "PUBLISHED": "此更新包已经审核上架。", "OFFLINE": "此更新包已下架，需要重新发布时请导出新版本。"}
    print(messages.get(package["status"], "请在管理后台的 App包管理中核验并提交审核。"))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, RuntimeError, OSError, KeyError, subprocess.CalledProcessError) as error:
        raise SystemExit("打包上传失败: " + str(error)) from None
