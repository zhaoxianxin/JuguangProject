"""Only invoked on the disposable viewer test schema."""
import json
import subprocess

def verify_community(client, sql, origin):
    person, viewer, tv, guest, reviewer, editor = (client() for _ in range(6))
    uid = int(person.app("19900000081")["user"]["id"])
    viewer.app("19900000082")
    reviewer.admin("reviewer")
    editor.admin("editor")
    api = "/api/v1/"
    did = guest.request(api+"feed")["items"][0]["id"]
    one, two = guest.request(api+"dramas/"+did+"/episodes")["items"]
    messages = api+"episodes/"+one["id"]+"/messages"
    review = "/admin/v1/community"
    comment = dict(kind="COMMENT",body="这段镜头很精彩",positionMs=1200,spoiler=True)
    dan = dict(kind="DANMAKU",body="这个反转！",positionMs=1500)
    guest.request(messages,comment,status=401)
    viewer.request(api+"episodes/"+two["id"]+"/messages",status=402)
    person.request(messages,dan,status=403)
    person.request(messages,dict(comment,body="<script>"),status=400)
    person.request(messages,dict(comment,positionMs=999999999),status=400)
    item=person.request(messages,comment)
    assert item["status"]=="PENDING" and not guest.request(messages)["items"]
    assert person.request(messages)["items"][0]["mine"]
    editor.request(review,status=403)
    assert reviewer.request(review+"?page=1&pageSize=10")["items"][0]["id"]==item["id"]
    def decide(mid,action,version=0,status=200):
        return reviewer.request(review+"/"+mid,dict(action=action,version=version),"PATCH",status=status)
    mid=item["id"]
    decide(mid,"APPROVE")
    decide(mid,"HIDE",status=409)
    decide(mid,"FEATURE",1)
    assert guest.request(messages)["items"][0]["spoiler"]
    target=api+"messages/"+mid
    for _ in range(2):
        viewer.request(target+"/like",method="PUT")
    assert viewer.request(messages+"?sort=HOT")["items"][0]["likes"]==1
    viewer.request(target+"/block",method="PUT")
    assert not viewer.request(messages)["items"]
    blocked=viewer.request(api+"me/blocked")
    viewer.request(api+"me/blocked/"+blocked[0]["id"],method="DELETE")
    assert viewer.request(messages)["items"][0]["featured"]
    viewer.request(target+"/flag",method="PUT")
    assert reviewer.request(review+"?status=FLAGGED")[0]["flags"]==1
    assert not viewer.request(messages)["items"]
    decide(mid,"HIDE",3)
    assert not guest.request(messages)["items"]
    viewer.request(target,method="DELETE",status=404)
    person.request(target,method="DELETE")
    print("PASS private pending, review, likes, spoiler, report, block, hide, removal")
    sid=person.request(api+"episodes/"+one["id"]+"/play-sessions",{"deviceId":"tv-tests"})["playSessionId"]
    cast=api+"play-sessions/"+sid+"/cast"
    person.request(cast,{"positionMs":500},status=403)
    sql(f"""INSERT INTO store_purchase(user_id,product_id,platform,transaction_key,transaction_id,original_key,original_transaction_id,proof_cipher,expires_at,environment,verified_at,next_sync_at,completed)
       SELECT {uid},id,'APPLE',SHA2('isolated',256),'isolated',SHA2('isolated',256),'isolated',X'00',UTC_TIMESTAMP()+INTERVAL 1 DAY,'TEST',UTC_TIMESTAMP(),UTC_TIMESTAMP()+INTERVAL 1 DAY,1 FROM store_product WHERE kind='SUBSCRIPTION' LIMIT 1""")
    d=person.request(messages,dan)
    decide(d["id"],"APPROVE")
    assert guest.request(messages+"?kind=DANMAKU")["items"][0]["positionMs"]==1500
    assert not guest.request(messages+"?kind=DANMAKU&startMs=60000")["items"]
    moments = api+"episodes/"+one["id"]+"/moments"
    assert guest.request(moments)==[]
    peer=viewer.request(messages,dict(comment,spoiler=False))
    decide(peer["id"],"APPROVE")
    assert guest.request(moments)==[{"positionMs":1200,"viewers":2}]
    assert not guest.request(messages)["items"][0]["name"].endswith("0082")
    person.request(api+"messages/"+peer["id"]+"/block",method="PUT")
    assert not person.request(moments)
    viewer.request(cast,{"positionMs":0},status=403)
    def begin(auto=True):
        return person.request(cast,{"positionMs":500,"autoNext":auto})
    c=begin()
    data={"code":c["pairingCode"]}
    tv.request("/tv/api/pair",data)
    guest.request("/tv/api/pair",data,status=404)
    guest.request("/tv/api/stream/index.m3u8",status=403)
    viewer.request(api+"casts/"+c["id"],status=404)
    assert b"#EXTM3U" in tv.request("/tv/api/stream/index.m3u8",raw=True)
    c=begin()
    tv.request("/tv/api/stream/index.m3u8",status=404)
    credits = person.request(api+"me/credits?page=1&pageSize=10")["total"]
    subprocess.run(["node","scripts/verify_tv.cjs"],input=json.dumps(dict(origin=origin,code=c["pairingCode"],id=c["id"],access=person.token)),text=True,check=True)
    assert person.request(api+"me/credits?page=1&pageSize=10")["total"] == credits
    c=begin(False)
    tv.request("/tv/api/pair",{"code":c["pairingCode"]})
    end = tv.request("/tv/api/next",{"episodeId":one["id"]})
    assert end["ended"] and end["endReason"]=="DISABLED" and end["episodeId"]==one["id"]
    assert tv.request("/tv/api/next",{"episodeId":one["id"]})["revision"]==end["revision"]
    restarted=person.request(api+"casts/"+c["id"],{"action":"PLAY","positionMs":0},"PATCH")
    assert not restarted["ended"] and restarted["targetMs"]==0
    c=begin()
    tv.request("/tv/api/pair",{"code":c["pairingCode"]})
    sql(f"UPDATE episode SET status='DRAFT' WHERE id={int(two['id'])}")
    try:
        end=tv.request("/tv/api/next",{"episodeId":one["id"]})
        assert end["ended"] and end["endReason"]=="UNAVAILABLE"
    finally:
        sql(f"UPDATE episode SET status='PUBLISHED' WHERE id={int(two['id'])}")
    print("PASS 连播不扣积分、关闭连播、下集不可用、重复结束和重播")
    c=begin()
    tv.request("/tv/api/pair",{"code":c["pairingCode"]})
    sql(f"UPDATE store_purchase SET revoked=1 WHERE user_id={uid}")
    tv.request("/tv/api/stream/index.m3u8",status=403)
    person.request(messages,dan,status=403)
    print("PASS VIP danmaku, pairing code reuse, ownership, expiry and segment entitlement")
