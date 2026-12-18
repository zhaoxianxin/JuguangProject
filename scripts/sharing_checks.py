"""Runs only through test_viewer_experience's disposable schema and API."""
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit
import re


def verify_sharing(client, sql):
    sender, guest, outsider = client(), client(), client()
    sender.app("19900000091")
    outsider.app("19900000092")
    base = "/api/v1/me/"
    attempt = base+"shares"
    complete = attempt+"/complete"
    guest.request(base+"sharing", status=401)
    guest.request(attempt, {"platform":"IOS"}, status=401)
    profile = sender.request(base+"sharing")
    code = profile["inviteCode"]
    assert re.fullmatch("[A-HJ-NP-Z2-9]{8}",code)
    assert sender.request(base+"sharing")["inviteCode"] == code
    assert outsider.request(base+"sharing")["inviteCode"] != code
    did = guest.request("/api/v1/feed")["items"][0]["id"]
    sender.request(attempt, {"platform":"WEB"}, status=400)
    sender.request(attempt, {"platform":"IOS", "dramaId":"99999999"}, status=404)
    ios = sender.request(attempt, {"platform":"IOS","dramaId":did})
    assert ios["inviteCode"] == code and ios["url"].endswith("/s/"+code+"?dramaId="+did)
    path = urlsplit(ios["url"])
    html = guest.request(path.path+"?"+path.query,raw=True).decode()
    assert "juguang:///invite?code="+code+"&amp;dramaId="+did in html
    assert ios["ticket"] not in html and "19900000091" not in html
    guest.request("/s/invalid",status=404)
    body = {"ticket":ios["ticket"], "event":"COMPLETED"}
    outsider.request(complete,body,status=404)
    sender.request(complete,dict(body,event="CANCELLED"),status=400)
    assert sender.request(base+"wallet")["balance"] == 100
    def submit(_):
        c=client()
        c.token=sender.token
        return c.request(complete,body)["granted"]
    with ThreadPoolExecutor(max_workers=6) as pool:
        assert sum(pool.map(submit,range(6))) == 1
    android = sender.request(attempt,{"platform":"ANDROID"})
    sender.request(complete, {"ticket":android["ticket"],"event":"COMPLETED"},status=400)
    assert sender.request(complete, {"ticket":android["ticket"],"event":"TARGET_SELECTED"})["granted"] == 1
    assert sender.request(base+"wallet")["balance"] == 102
    stale = sender.request(attempt,{"platform":"IOS"})
    sql("UPDATE share_attempt SET created_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 DAY) WHERE id='"+stale["ticket"]+"'")
    sender.request(complete,dict(body,ticket=stale["ticket"]),status=410)
    print("PASS 分享链接、匿名落地页、取消/越权/过期拦截、6 次并发回调仅赠 1 分")

    def signup(phone, source, invalid_first=False):
        c=client()
        auth="/api/v1/auth/sms/"
        challenge=c.request(auth+"challenges",{"phone":phone,"deviceId":"invite-test","purpose":"LOGIN"})
        data={"phone":phone,"deviceId":"invite-test","challengeId":challenge["challengeId"],"code":"123456"}
        if invalid_first:
            assert c.request(auth+"login",dict(data,inviteCode="00000000"),status=422)["code"]=="INVALID_INVITE"
        result=c.request(auth+"login",dict(data,inviteCode=source))
        c.token=result["accessToken"]
        c.request(auth+"login",dict(data,inviteCode=source),status=401)
        assert c.request(base+"wallet")["balance"]==100
    signup("19900000093",code.lower(),True)
    assert sender.request(base+"wallet")["balance"]==112
    signup("19900000094",code)
    profile=sender.request(base+"sharing")
    assert profile["invited"]==2 and profile["earned"]==22
    ledger=sender.request(base+"credits?page=1&pageSize=10")["items"]
    assert [x["delta"] for x in ledger]==[10,10,1,1,100]
    assert outsider.request(base+"wallet")["balance"]==100
    print("PASS 无效码纠正、两名新用户注册各得 100，邀请者每人得 10，重放无重复奖励")
