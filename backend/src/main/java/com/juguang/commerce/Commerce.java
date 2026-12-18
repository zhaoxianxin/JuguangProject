package com.juguang.commerce;

import com.juguang.auth.Crypto;
import com.juguang.common.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

@Service
public class Commerce {
  final Db db; final Crypto crypto; final StoreVerifier verifier; final StoreConfig config;
  public Commerce(Db d,Crypto c,StoreVerifier v,StoreConfig s){db=d;crypto=c;verifier=v;config=s;}
  String hash(String s){return HexFormat.of().formatHex(crypto.hash(s));}
  public static boolean flag(Object value){return Boolean.TRUE.equals(value)||(value instanceof Number n&&n.intValue()!=0);}
  @Transactional public Map<String,Object> account(long uid){
    // Lock parent before child, matching login and FK insertion order.
    db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE",uid);
    db.update("INSERT INTO commerce_account(user_id,account_token) VALUES(?,?) ON DUPLICATE KEY UPDATE user_id=commerce_account.user_id",uid,UUID.randomUUID().toString());
    return db.one("SELECT * FROM commerce_account WHERE user_id=? FOR UPDATE",uid);
  }
  /** Called within the registration transaction; unique ledger reference makes it once-only. */
  public void register(long uid){ register(uid,null); }
  @Transactional public void register(long uid, String inviteCode){
    var account=account(uid);
    if(!flag(account.get("welcome_granted"))){
      // Only the registration transaction can consume an invitation. Older accounts
      // already have welcome_granted, including the accounts migrated in V10.
      if(inviteCode!=null && !inviteCode.isBlank()){
        String code=inviteCode.strip().toUpperCase(Locale.ROOT);
        var owners=db.list("SELECT p.user_id FROM invite_profile p JOIN app_user u ON p.user_id=u.id WHERE p.invite_code=? AND u.status='ACTIVE' FOR UPDATE",code);
        check(!owners.isEmpty() && code.matches("[A-HJ-NP-Z2-9]{8}"),422,"INVALID_INVITE","分享码无效或已停用，请核对或清空后继续");
        long inviter=db.number(owners.getFirst(),"user_id");
        check(inviter!=uid,422,"INVALID_INVITE","不能使用自己的分享码");
        db.update("INSERT INTO registration_invite(new_user_id,inviter_id) VALUES(?,?)",uid,inviter);
        credit(inviter,10,"REFERRAL","referral:"+uid);
      }
      credit(uid,100,"WELCOME","registration");
      db.update("UPDATE commerce_account SET welcome_granted=TRUE WHERE user_id=?",uid);
    }
  }
  void credit(long uid,long delta,String reason,String reference){
    var account=account(uid);
    if(db.exists("SELECT id FROM credit_ledger WHERE user_id=? AND reference_key=?",uid,reference))return;
    long balance=Math.addExact(db.number(account,"balance"),delta);
    db.update("UPDATE commerce_account SET balance=? WHERE user_id=?",balance,uid);
    db.update("INSERT INTO credit_ledger(user_id,delta,balance_after,reason,reference_key) VALUES(?,?,?,?,?)",uid,delta,balance,reason,reference);
  }
  // Both the admin list and playback use the latest non-revoked store period.
  static final String STORE_EXPIRY = """
      (SELECT MAX(p.expires_at) FROM store_purchase p
       WHERE p.user_id=u.id AND p.revoked=FALSE AND p.expires_at>UTC_TIMESTAMP(3)
       AND NOT EXISTS(SELECT 1 FROM store_purchase newer WHERE newer.platform=p.platform
         AND newer.original_key=p.original_key AND newer.purchased_at>p.purchased_at))
      """;
  static final String MANUAL_EXPIRY = "IF(u.vip_until>UTC_TIMESTAMP(3),u.vip_until,NULL)";
  private Timestamp membershipExpiry(long uid) {
    var result=db.one("SELECT "+MANUAL_EXPIRY+" manual_until,"+STORE_EXPIRY+" store_until FROM app_user u WHERE u.id=?",uid);
    Timestamp manual=(Timestamp)result.get("manual_until"),store=(Timestamp)result.get("store_until");
    return manual==null || (store!=null && store.after(manual)) ? store : manual;
  }
  public boolean member(long uid){return uid>0 && membershipExpiry(uid)!=null;}
  @Transactional public Object wallet(long uid){
    var a=account(uid);
    var expiry=membershipExpiry(uid);
    return map("balance",a.get("balance"),"accountToken",a.get("account_token"),"isMember",expiry!=null,
      "memberExpiresAt",expiry==null?null:expiry.toInstant().toString());
  }
  public Object products(String platform){return products(platform,false);}
  public List<Map<String,Object>> products(String platform,boolean previewCredits){
    check(Set.of("APPLE","GOOGLE").contains(platform),400,"INVALID_PLATFORM","请选择苹果或谷歌商店");
    boolean localPreview=previewCredits && "true".equals(config.value("DRAMA_LOCAL_MODE","false"));
    String skuColumn=platform.equals("APPLE")?"apple_product_id":"google_product_id";
    // Only the local development client may preview never-published credit tiers.
    // A preview cannot enter the native store lookup or checkout.
    return db.list("""
        SELECT * FROM store_product
        WHERE enabled=TRUE OR (? AND kind='CREDITS' AND mapping_locked=FALSE
          AND code IN ('credits_100','credits_300','credits_500','credits_1000'))
        ORDER BY id
        """,localPreview).stream()
      .filter(x->!flag(x.get("enabled")) || x.get(skuColumn)!=null)
      .map(x->{
        boolean preview=!flag(x.get("enabled"));
        return map("id",x.get("id").toString(),"name",x.get("name"),"kind",x.get("kind"),"credits",x.get("credits"),
          "referencePriceUsd",x.get("price_usd"),"storeProductId",preview?"":x.get(skuColumn),
          "basePlanId",x.get("google_base_plan_id"),"preview",preview,"available",!preview&&config.ready(platform));
      }).toList();
  }
  public Object access(long uid,Map<String,Object> episode){
    boolean free=flag(episode.get("is_free"));
    boolean unlocked=uid>0&&db.exists("SELECT id FROM episode_unlock WHERE user_id=? AND drama_id=? AND episode_no=?",uid,episode.get("drama_id"),episode.get("episode_no"));
    boolean vip=member(uid);
    return map("canWatch",free||unlocked||vip,"isFree",free,"creditCost",episode.get("credit_cost"),
      "unlocked",unlocked,"isMember",vip,"loginRequired",!free&&uid==0);
  }
  public void requireWatch(long uid,Map<String,Object> episode){
    @SuppressWarnings("unchecked") var rights=(Map<String,Object>)access(uid,episode);
    check(flag(rights.get("canWatch")),uid==0?401:402,uid==0?"LOGIN_REQUIRED":"EPISODE_LOCKED",uid==0?"登录后订阅会员或使用积分解锁":"此集需要会员或积分解锁");
  }
  @Transactional public Object unlock(long uid,Map<String,Object> episode){
    var a=account(uid); // Serializes all spending/credit/refund operations for this user.
    @SuppressWarnings("unchecked") var rights=(Map<String,Object>)access(uid,episode);
    // Entitlement is keyed by work + episode number, never the transient revision's episode id.
    if(flag(rights.get("canWatch")))return map("access",rights,"wallet",wallet(uid),"chargedCredits",0);
    long cost=db.number(episode,"credit_cost");
    check(cost>0,422,"INVALID_EPISODE_PRICE","收费剧集积分配置异常");
    check(db.number(a,"balance")>=cost,409,"INSUFFICIENT_CREDITS","积分不足，请充值或订阅会员");
    db.update("INSERT INTO episode_unlock(user_id,drama_id,episode_no,credits_paid) VALUES(?,?,?,?)",uid,episode.get("drama_id"),episode.get("episode_no"),cost);
    credit(uid,-cost,"EPISODE_UNLOCK","episode:"+episode.get("drama_id")+":"+episode.get("episode_no"));
    return map("access",access(uid,episode),"wallet",wallet(uid),"chargedCredits",cost);
  }
  public Map<String,Object> product(String platform,String sku){
    check(Set.of("APPLE","GOOGLE").contains(platform),400,"INVALID_PLATFORM","商店类型错误");
    return db.one("SELECT * FROM store_product WHERE "+(platform.equals("APPLE")?"apple_product_id":"google_product_id")+"=?",sku);
  }
  public StoreVerifier.Verified verify(String platform,String sku,String proof){
    var product=product(platform,sku);
    var verified=platform.equals("APPLE")?verifier.apple(proof,false):verifier.google(proof,product);
    check(sku.equals(verified.productId()),422,"STORE_PRODUCT_MISMATCH","购买的商品与提交的商品不一致");
    return verified;
  }
  @Transactional public Object grant(long uid,StoreVerifier.Verified v){
    var a=account(uid);var p=product(v.platform(),v.productId());
    check(a.get("account_token").equals(v.accountToken()),403,"PURCHASE_ACCOUNT_MISMATCH","此交易不属于当前剧光账号，请使用原账号恢复购买");
    check(v.quantity()==1,422,"UNSUPPORTED_QUANTITY","暂不支持多数量购买");
    boolean sub="SUBSCRIPTION".equals(p.get("kind"));
    check(sub==(v.expiry()!=null),422,"STORE_PRODUCT_MISMATCH","商店商品类型与配置不符");
    String key=hash(v.transactionId()),original=hash(v.originalId());
    check(!db.exists("SELECT id FROM store_purchase WHERE platform=? AND original_key=? AND user_id<>?",v.platform(),original,uid),403,"PURCHASE_ACCOUNT_MISMATCH","订阅已经绑定其他账号");
    if(v.linkedToken()!=null){
      String linked=hash(v.linkedToken());
      check(!db.exists("SELECT id FROM store_purchase WHERE platform='GOOGLE' AND transaction_key=? AND user_id<>?",linked,uid),403,"PURCHASE_ACCOUNT_MISMATCH","原订阅已绑定其他账号");
      db.update("UPDATE store_purchase SET revoked=TRUE WHERE platform='GOOGLE' AND transaction_key=?",linked);
    }
    var existing=db.list("SELECT * FROM store_purchase WHERE platform=? AND transaction_key=? FOR UPDATE",v.platform(),key);
    long id;boolean revoked=v.revoked();
    if(existing.isEmpty()){
      // Disabled catalog entries still accept already-paid verified transactions, so no money is stranded.
      id=db.id("INSERT INTO store_purchase(user_id,product_id,platform,transaction_key,transaction_id,original_key,original_transaction_id,proof_cipher,expires_at,revoked,environment,purchased_at,verified_at,next_sync_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 10 MINUTE))",
        uid,p.get("id"),v.platform(),key,v.platform().equals("GOOGLE")?key:v.transactionId(),original,
        v.platform().equals("GOOGLE")?original:v.originalId(),crypto.encrypt(v.proof()),v.expiry()==null?null:Timestamp.from(v.expiry()),revoked,v.environment(),Timestamp.from(v.purchaseTime()));
      if(!sub&&!revoked){long credits=db.number(p,"credits");credit(uid,credits,"STORE_PURCHASE","purchase:"+id);db.update("UPDATE store_purchase SET credits_granted=? WHERE id=?",credits,id);}
    }else{
      var old=existing.getFirst();id=db.number(old,"id");
      check(db.number(old,"user_id")==uid&&db.number(old,"product_id")==db.number(p,"id"),403,"PURCHASE_ACCOUNT_MISMATCH","交易归属不匹配");
      // A revoked subscription may recover after account hold on Google. Refunds for consumables latch.
      if(!sub)revoked=revoked||flag(old.get("revoked"));
      if(revoked&&!flag(old.get("revoked"))&&db.number(old,"credits_granted")>0)
        credit(uid,-db.number(old,"credits_granted"),"STORE_REFUND","refund:"+id);
      db.update("UPDATE store_purchase SET expires_at=?,revoked=?,verified_at=UTC_TIMESTAMP(3),next_sync_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 10 MINUTE) WHERE id=?",v.expiry()==null?null:Timestamp.from(v.expiry()),revoked,id);
    }
    return map("purchaseId",""+id,"kind",p.get("kind"),"wallet",wallet(uid));
  }
  public void finish(long uid,StoreVerifier.Verified v){
    if(v.revoked())return;
    if(v.platform().equals("GOOGLE"))verifier.completeGoogle(v.proof(),product(v.platform(),v.productId()));
    db.update("UPDATE store_purchase SET completed=TRUE WHERE user_id=? AND platform=? AND transaction_key=?",uid,v.platform(),hash(v.transactionId()));
  }
  public Object ledger(long uid,AdminPage.Query paging){return AdminPage.query(db,paging,"SELECT id,delta,balance_after,reason,created_at FROM credit_ledger WHERE user_id=? ORDER BY id DESC","SELECT COUNT(*) n FROM credit_ledger WHERE user_id=?",100,this::rows,uid);}
  public List<Map<String,Object>> rows(List<Map<String,Object>> rows){return rows.stream().map(r->{Map<String,Object> o=new LinkedHashMap<>();r.forEach((k,v)->o.put(k,v instanceof Timestamp t?t.toInstant().toString():k.endsWith("id")&&v!=null?v.toString():v));return o;}).toList();}
  public record Product(String code,String name,String kind,java.math.BigDecimal priceUsd,int credits,String appleProductId,String googleProductId,String googleBasePlanId,boolean enabled,long expectedVersion){}
  @Transactional public Object save(Long id,Product p,long admin){
    check(p.code()!=null&&p.code().matches("[a-zA-Z0-9_.-]{1,64}")&&p.name()!=null&&!p.name().isBlank()&&p.name().length()<=100,400,"INVALID_PRODUCT","商品编号和名称不正确");
    check(Set.of("SUBSCRIPTION","CREDITS").contains(Objects.toString(p.kind(),""))&&p.priceUsd()!=null&&p.priceUsd().signum()>0&&p.priceUsd().scale()<=2&&p.priceUsd().compareTo(new java.math.BigDecimal("99999"))<=0,400,"INVALID_PRODUCT","商品类型或美元参考价格不正确");
    check(p.kind().equals("CREDITS")?(p.credits()>0&&p.credits()<=1000000):p.credits()==0,400,"INVALID_PRODUCT","积分商品需配置积分数，订阅商品积分数为零");
    for(String sku:List.of(Objects.toString(p.appleProductId(),""),Objects.toString(p.googleProductId(),"")))check(sku.isBlank()||sku.matches("[a-zA-Z0-9_.-]{1,180}"),400,"INVALID_PRODUCT","商店商品 ID 格式不正确");
    check(!p.enabled()||p.appleProductId()!=null&&!p.appleProductId().isBlank()||p.googleProductId()!=null&&!p.googleProductId().isBlank(),400,"INVALID_PRODUCT","启用前至少关联一个商店商品");
    check(!p.kind().equals("SUBSCRIPTION")||p.googleProductId()==null||p.googleProductId().isBlank()||p.googleBasePlanId()!=null&&p.googleBasePlanId().matches("[a-z0-9-]{1,100}"),400,"INVALID_PRODUCT","Google 订阅必须配置基础方案 ID");
    if(id!=null){
      var old=db.one("SELECT * FROM store_product WHERE id=? FOR UPDATE",id);
      check(db.number(old,"version")==p.expectedVersion(),409,"VERSION_CONFLICT","商品已修改，请刷新");
      // Never reinterpret a historical store transaction as a different product or amount.
      if(flag(old.get("mapping_locked"))||db.exists("SELECT id FROM store_purchase WHERE product_id=?",id))check(Objects.equals(old.get("kind"),p.kind())&&db.number(old,"credits")==p.credits()&&Objects.equals(old.get("apple_product_id"),blank(p.appleProductId()))&&Objects.equals(old.get("google_product_id"),blank(p.googleProductId()))&&Objects.equals(old.get("google_base_plan_id"),blank(p.googleBasePlanId())),409,"PRODUCT_IN_USE","曾启用或已有交易的商品不能更改类型、积分或商店映射，请新建商品");
      db.update("UPDATE store_product SET code=?,name=?,kind=?,price_usd=?,credits=?,apple_product_id=?,google_product_id=?,google_base_plan_id=?,enabled=?,mapping_locked=(mapping_locked OR ?),version=version+1 WHERE id=?",p.code(),p.name(),p.kind(),p.priceUsd(),p.credits(),blank(p.appleProductId()),blank(p.googleProductId()),blank(p.googleBasePlanId()),p.enabled(),p.enabled(),id);
    }else{id=db.id("INSERT INTO store_product(code,name,kind,price_usd,credits,apple_product_id,google_product_id,google_base_plan_id,enabled,mapping_locked) VALUES(?,?,?,?,?,?,?,?,?,?)",p.code(),p.name(),p.kind(),p.priceUsd(),p.credits(),blank(p.appleProductId()),blank(p.googleProductId()),blank(p.googleBasePlanId()),p.enabled(),p.enabled());}
    db.update("INSERT INTO audit_log(actor_id,actor_snapshot,action,target_type,target_id,after_data,request_id,result) VALUES(?,?,'commerce.product.save','store_product',?,?,?,'SUCCESS')",admin,db.json(map("id",""+admin)),""+id,db.json(p),UUID.randomUUID().toString());
    return map("id",""+id);
  }
  String blank(String s){return s==null||s.isBlank()?null:s.strip();}
}
