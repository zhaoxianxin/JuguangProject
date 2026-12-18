"""Run only in the disposable viewer schema."""
from datetime import datetime, timedelta, timezone
from urllib.parse import quote
from uuid import uuid4


def verify_accounts(client, reviewer, editor, operator, paid, sql):
    person = client()
    tokens = person.app("19900000065")
    uid = tokens["user"]["id"]
    root = "/admin/v1/accounts"
    base = root + "/" + uid
    me = "/api/v1/me"
    query = "?page=1&pageSize=10&keyword="
    def row(extra=""):
        return next(r for r in reviewer.request(root+query+uid+extra)["items"] if r["id"] == uid)

    def action(kind, status=200, key=None, **params):
        body = dict(action=kind, reason="隔离测试", expectedVersion=row()["version"])
        body.update(params)
        return reviewer.request(base+"/actions", body, status=status,
                                headers={"Idempotency-Key":key or str(uuid4())})

    for agent in (operator, editor):
        agent.request(root, status=403)
        agent.request(base+"/credits", status=403)
        agent.request(base+"/actions", dict(action="DELETE",expectedVersion=0,confirmed=True),status=403)
    assert row()["balance"] == 100 and row()["sessions"] == 1
    assert not any(k in row() for k in ("phone_cipher","phone_hmac","account_token","subject"))
    action("PROFILE",400,nickname="  ")
    action("PROFILE",nickname="山海测试者",note="后台可见")
    assert reviewer.request(root+query+quote("山海测试"))["items"][0]["id"] == uid
    assert person.request(me)["nickname"]=="山海测试者" and "后台可见" not in str(person.request(me))
    action("CREDIT",409,expectedVersion=0,expectedBalance=100,delta=5)
    action("CREDIT",400,delta=1.5,expectedBalance=100)
    action("CREDIT",409,delta=-101,expectedBalance=100)
    action("CREDIT",409,delta=10,expectedBalance=200)
    key=str(uuid4())
    issued = action("CREDIT",key=key,delta=35,expectedBalance=100)
    assert issued == action("CREDIT",key=key,delta=35,expectedBalance=100,expectedVersion=1)
    action("CREDIT",409,key=key,delta=52,expectedBalance=100,expectedVersion=1)
    action("CREDIT",delta=-10,expectedBalance=135)
    entries=reviewer.request(base+"/credits?page=1&pageSize=10")["items"]
    assert [(r["reason"],r["balance_after"]) for r in entries[:2]]==[("ADMIN_DEBIT",125),("ADMIN_CREDIT",135)]
    assert entries[0]["operator_name"]=="reviewer" and entries[0]["adjustment_note"]=="隔离测试"
    public=person.request(me+"/credits?page=1&pageSize=10")
    assert "隔离测试" not in str(public) and public["items"][0]["delta"]==-10
    assert person.request(me+"/wallet")["balance"]==125
    print("PASS reviewer 权限、昵称、内部备注、积分余额冲突、重复请求、扣减与流水隔离")
    expiry=(datetime.now(timezone.utc)+timedelta(days=30)).isoformat()
    action("MEMBERSHIP",400,membership="VIP",expiresAt="2020-01-01T00:00:00Z")
    action("MEMBERSHIP",membership="VIP",expiresAt=expiry)
    assert row("&membership=MANUAL")["manual_until"]
    assert person.request(me+"/wallet")["isMember"] and person.request(paid+"/access")["canWatch"]
    assert person.request(paid+"/unlock",{})["chargedCredits"]==0
    action("MEMBERSHIP",membership="NORMAL")
    assert not person.request(paid+"/access")["canWatch"]
    sql(f"""INSERT INTO store_purchase(user_id,product_id,platform,transaction_key,transaction_id,original_key,original_transaction_id,proof_cipher,expires_at,environment,verified_at,next_sync_at,completed)
       SELECT {int(uid)},id,'APPLE',SHA2('acct',256),'acct',SHA2('acct',256),'acct',X'00',UTC_TIMESTAMP()+INTERVAL 1 DAY,'TEST',UTC_TIMESTAMP(),UTC_TIMESTAMP()+INTERVAL 1 DAY,1 FROM store_product WHERE kind='SUBSCRIPTION' LIMIT 1""")
    action("MEMBERSHIP",membership="VIP",expiresAt=expiry)
    assert row()["manual_until"]==person.request(me+"/wallet")["memberExpiresAt"]
    action("MEMBERSHIP",membership="NORMAL")
    assert person.request(me+"/wallet")["memberExpiresAt"]==row("&membership=STORE")["store_until"]
    print("PASS 赠送 VIP、付费视频、回收赠送、保留商店订阅")
    for kind in ("DISABLE","DELETE","LOGOUT"):
        action(kind,400)
    action("DISABLE",confirmed=True)
    person.request(me,status=401)
    person.request("/api/v1/auth/refresh",dict(refreshToken=tokens["refreshToken"]),status=401)
    action("ENABLE",400)
    action("ENABLE",confirmed=True)
    person.request(me,status=401)
    assert row()["sessions"]==0
    action("DELETE",confirmed=True)
    deleted=row("&status=DELETED")
    assert deleted["nickname"]=="已注销用户" and not deleted["admin_note"] and not deleted["identity_type"]
    assert not any(r["id"]==uid for r in reviewer.request(root+query+uid)["items"])
    reviewer.request(base+"/actions",dict(action="ENABLE",reason="不可恢复",expectedVersion=deleted["version"],confirmed=True),status=409)
    assert len(reviewer.request(base+"/credits"))==3
    assert int(sql(f"SELECT COUNT(*) FROM audit_log WHERE target_type='user' AND target_id='{int(uid)}' AND action='account.credit'").stdout.splitlines()[-1])==2
    print("PASS 二次确认、撤销令牌、启用不复活旧会话、不可逆注销、保留账本与审计")
