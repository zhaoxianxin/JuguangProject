#!/usr/bin/env python3
"""Exercise the viewer and operations APIs with generated media in a disposable database."""
import os
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path
from api_client import Client, ROOT
from dev import JAVA_HOME, credentials, mysql
from seed_demo import seed


def verify(client, sql):
    viewer, other, guest, ops, editor = (client() for _ in range(5))
    login_time = time.time()
    viewer.app("19900000051")
    other.app("19900000052")
    ops.admin("operator")
    editor.admin("editor")
    api = "/api/v1/"
    listing = guest.request(api+"feed")["items"]
    assert len(listing) == 3 and all(d["freeEpisodeCount"] == 1 for d in listing)
    did = listing[0]["id"]
    detail = api+"dramas/"+did
    one, two = viewer.request(detail+"/episodes")["items"]
    history = api+"me/history"
    favorites = api+"me/favorites"
    for path in (history, favorites, api+"me/feedback", api+"me/credits"):
        guest.request(path, status=401)
    for work in listing:
        viewer.request(favorites+"/"+work["id"], method="PUT", status=204)
    other.request(favorites+"/"+did, method="PUT", status=204)
    assert viewer.request(favorites+"?page=2&pageSize=2")["totalPages"] == 2
    assert len(viewer.request(favorites)["items"]) == 3
    assert guest.request(api+"rankings?period=week&limit=1")["items"][0]["id"] == did

    def start():
        return viewer.request(api+"episodes/"+one["id"]+"/play-sessions", {"deviceId":"viewer-tests"})

    def save(s, seq, pos):
        return viewer.request(api+"play-sessions/"+s["playSessionId"]+"/progress",
            {"seq":seq,"positionMs":pos,"historyEpoch":s["historyEpoch"]}, "PUT")["accepted"]

    first = start()
    half = one["durationMs"] // 2
    assert save(first, 1, half)
    assert viewer.request(detail)["resume"]["positionMs"] == half
    assert not guest.request(detail)["resume"] and not other.request(detail)["resume"]
    assert viewer.request(history+"?page=1&pageSize=1")["items"][0]["playEpisodeId"] == one["id"]
    assert start()["resumePositionMs"] == half
    viewer.request(history+"/"+did, method="DELETE", status=204)
    assert not save(first, 2, half+1) and not viewer.request(history)["items"]
    assert save(start(), 1, one["durationMs"])
    assert viewer.request(detail)["resume"]["playEpisodeId"] == two["id"]
    assert start()["resumePositionMs"] == 0
    assert not viewer.request(api+"episodes/"+two["id"]+"/access")["canWatch"]
    ledger = api+"me/credits?page=1&pageSize=10"
    assert viewer.request(ledger)["items"][0]["balance_after"] == 100
    paid = api+"episodes/"+two["id"]
    assert viewer.request(paid+"/unlock", {})["chargedCredits"] == 10
    assert viewer.request(paid+"/unlock", {})["chargedCredits"] == 0
    for device in ("viewer-ios","viewer-android"):
        assert viewer.request(paid+"/access")["unlocked"]
        assert viewer.request(paid+"/play-sessions", {"deviceId":device})["playSessionId"]
    other.request(paid+"/play-sessions", {"deviceId":"other"}, status=402)
    assert viewer.request(detail)["unlockedEpisodeNos"] == [2]
    assert viewer.request(ledger)["items"][0]["balance_after"] == 90
    assert not other.request(detail)["unlockedEpisodeNos"]
    print("PASS 续播、单条删除、迟到进度、追剧榜、积分解锁及账号隔离")

    words = "/admin/v1/search-hotwords"
    word = dict(word="星河",sortOrder=1,enabled=True,startsAt="2025-01-01T00:00:00Z",endsAt="2036-01-01T00:00:00Z")
    editor.request(words, word, status=403)
    wid = ops.request(words, word)["id"]
    entry = ops.request(words+"?page=1&pageSize=10")["items"][0]
    assert entry["id"] == wid and "星河" in guest.request(api+"search/hotwords")
    edit = words+"/"+wid
    version = entry["version"]
    ops.request(edit+"?version="+str(version),method="DELETE",status=409)
    disabled = dict(word,version=version,enabled=False)
    ops.request(edit,disabled,"PATCH")
    ops.request(edit,disabled,"PATCH",status=409)
    assert "星河" not in guest.request(api+"search/hotwords")
    ops.request(edit+"?version="+str(version+1),method="DELETE")
    print("PASS 搜索热词、角色权限、启停与并发版本校验")

    queue = "/admin/v1/feedback"
    def ticket(user):
        return queue+"/"+user.request(api+"feedback",{"type":"PLAYBACK","description":"转圈"})["id"]
    public, private, anonymous = ticket(viewer), ticket(viewer), ticket(guest)
    assert ops.request(queue+"?status=OPEN&page=1&pageSize=10")["total"] == 3
    reply = dict(resolution="已修复",replyToUser=True)
    ops.request(anonymous,reply,"PATCH",status=400)
    ops.request(public,reply,"PATCH")
    ops.request(public,reply,"PATCH",status=409)
    ops.request(private,{"resolution":"内部跟进"},"PATCH")
    mine = api+"me/feedback?page=1&pageSize=10"
    rows = viewer.request(mine)["items"]
    assert len(rows) == 2 and not rows[0]["reply"] and rows[1]["reply"] == "已修复"
    assert "内部跟进" not in str(rows) and not other.request(mine)["items"]
    assert ops.request(queue+"?status=RESOLVED&page=1&pageSize=10")["total"] == 2
    print("PASS 匿名反馈、本人回复、内部备注隔离与重复处理冲突")
    # Republish a real clone with a new database id and a different price.
    reviewer = client()
    reviewer.admin("reviewer")
    admin = "/admin/v1/dramas/"+did
    draft = editor.request(admin+"/revisions", {})
    revision = "/admin/v1/revisions/"+draft["id"]
    ep = draft["episodes"][1]
    changed = editor.request(revision+"/episodes/"+ep["id"], {
        "expectedVersion":draft["version"], "title":ep["title"], "episodeNo":2,
        "assetId":ep["assetId"], "isFree":False, "creditCost":30}, "PATCH")
    submitted = editor.request(revision+"/submit", {"expectedVersion":changed["version"]})
    reviewer.request(revision+"/review", {"expectedVersion":submitted["version"],
        "decision":"APPROVE", "comment":"审核临时库内的演示片调价版本"})
    ops.request(admin+"/publish", {"revisionId":draft["id"], "expectedVersion":1, "publishAt":None})
    latest = guest.request(detail+"/episodes")["items"][1]
    assert latest["id"] != two["id"] and latest["creditCost"] == 30
    paid = api+"episodes/"+latest["id"]
    assert viewer.request(paid+"/access")["canWatch"]
    assert not other.request(paid+"/access")["canWatch"]
    assert viewer.request(paid+"/unlock", {})["chargedCredits"] == 0
    assert viewer.request(paid+"/play-sessions", {"deviceId":"viewer-ios"})["playSessionId"]
    from account_checks import verify_accounts
    verify_accounts(client,reviewer,editor,ops,paid,sql)
    return login_time, paid

def verify_new_device(client, login_time, paid):
    # Respect the one-minute SMS challenge window even in the disposable environment.
    time.sleep(max(0, (int(login_time // 60)+1)*60 + 1 - time.time()))
    device = client()
    phone = "19900000051"
    challenge = device.request("/api/v1/auth/sms/challenges", {
        "phone":phone, "deviceId":"second-android", "purpose":"LOGIN"})
    device.token = device.request("/api/v1/auth/sms/login", {"phone":phone,
        "challengeId":challenge["challengeId"], "code":"123456", "deviceId":"second-android"})["accessToken"]
    rights = device.request(paid+"/access")
    assert rights["unlocked"] and rights["canWatch"]
    assert device.request(paid+"/play-sessions", {"deviceId":"second-android"})["playSessionId"]
    assert device.request(paid+"/unlock", {})["chargedCredits"] == 0
    entries = device.request("/api/v1/me/credits?page=1&pageSize=10")["items"]
    assert len([e for e in entries if e["reason"]=="EPISODE_UNLOCK"]) == 1
    assert entries[0]["balance_after"] == 90
    print("PASS 二次登录、换设备重播、重新发布和涨价后仅一笔 10 积分扣款")


def main():
    cfg = credentials()
    assert cfg["DRAMA_LOCAL_MODE"] == "true"
    jar = next((ROOT/"backend/target").glob("juguang-api-*.jar"))
    schema = "juguang_viewer_test_"+secrets.token_hex(6)
    password = cfg["MYSQL_ROOT_PASSWORD"]
    with socket.socket() as listener:
        listener.bind(("127.0.0.1",0))
        port = listener.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"

    class IsolatedClient(Client):
        def request(self, path, *args, **kwargs):
            assert path.startswith("/")
            return super().request(origin+path,*args,**kwargs)

    with tempfile.TemporaryDirectory() as tmp:
        env = dict(os.environ, **cfg)
        env.update(DRAMA_API_PORT=str(port),DRAMA_BIND="127.0.0.1",DRAMA_PUBLIC_URL=origin,
                   DRAMA_MEDIA_ROOT=tmp+"/media",DRAMA_DB_USER="root",DRAMA_DB_PASSWORD=password,
                   DRAMA_DB_URL=f"jdbc:mysql://127.0.0.1:3307/{schema}?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true")
        mysql("CREATE DATABASE "+schema+" CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci",password)
        try:
            with open(ROOT/".local/viewer-test.log","w") as log:
                server = subprocess.Popen([JAVA_HOME+"/bin/java","-jar",str(jar)],env=env,stdout=log,stderr=subprocess.STDOUT)
                try:
                    for _ in range(100):
                        if server.poll() is not None:
                            raise RuntimeError("Test server stopped. See .local/viewer-test.log")
                        try:
                            with urllib.request.urlopen(origin+"/actuator/health",timeout=1) as res:
                                if res.status == 200:
                                    break
                        except OSError:
                            time.sleep(.25)
                    else:
                        raise RuntimeError("Test server timed out")
                    seed(IsolatedClient,Path(tmp))
                    login_time, paid = verify(IsolatedClient,lambda query:mysql('USE '+schema+'; '+query,password))
                    from community_checks import verify_community
                    verify_community(IsolatedClient,lambda query:mysql('USE '+schema+'; '+query,password),origin)
                    from sharing_checks import verify_sharing
                    verify_sharing(IsolatedClient,lambda query:mysql('USE '+schema+'; '+query,password))
                    verify_new_device(IsolatedClient, login_time, paid)
                finally:
                    server.terminate()
                    server.wait(timeout=20)
        finally:
            mysql("DROP DATABASE "+schema,password)


if __name__ == "__main__":
    main()
