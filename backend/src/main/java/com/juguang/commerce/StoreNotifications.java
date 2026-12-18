package com.juguang.commerce;

import com.juguang.common.*;
import com.juguang.auth.Crypto;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.oauth2.jwt.*;
import jakarta.servlet.http.HttpServletRequest;
import static com.juguang.common.Failure.check;

@RestController
public class StoreNotifications {
  final Commerce commerce;final StoreVerifier verifier;final StoreConfig config;final Db db;final Crypto crypto;
  final NimbusJwtDecoder google=NimbusJwtDecoder.withJwkSetUri("https://www.googleapis.com/oauth2/v3/certs").build();
  final org.slf4j.Logger log=org.slf4j.LoggerFactory.getLogger(getClass());
  public StoreNotifications(Commerce c,StoreVerifier v,StoreConfig s,Db d,Crypto k){commerce=c;verifier=v;config=s;db=d;crypto=k;google.setJwtValidator(JwtValidators.createDefaultWithIssuer("https://accounts.google.com"));}
  public record Apple(@jakarta.validation.constraints.NotBlank String signedPayload){}
  @PostMapping("/api/v1/store/notifications/apple") public Object apple(@jakarta.validation.Valid @RequestBody Apple body){
    var notification=verifier.notification(body.signedPayload());String event=notification.getNotificationUUID();
    check(event!=null,422,"INVALID_STORE_NOTIFICATION","通知缺少标识");
    if(db.exists("SELECT event_id FROM store_notification WHERE platform='APPLE' AND event_id=?",event))return Api.ok(Map.of());
    if(notification.getData()!=null&&notification.getData().getSignedTransactionInfo()!=null){
      var signed=verifier.decodeApple(notification.getData().getSignedTransactionInfo());
      var verified=verifier.apple(signed.getTransactionId(),true);
      deliver(verified);
      if(verified.expiry()!=null)for(var state:verifier.appleSubscriptionStates(verified.transactionId()))deliver(state);
    }
    db.update("INSERT IGNORE INTO store_notification(platform,event_id) VALUES('APPLE',?)",event);return Api.ok(Map.of());
  }
  @PostMapping("/api/v1/store/notifications/google") public Object google(@RequestBody Map<String,Object> body,HttpServletRequest request){
    String bearer=request.getHeader("Authorization");check(bearer!=null&&bearer.startsWith("Bearer "),401,"INVALID_STORE_NOTIFICATION","缺少通知认证");
    try{
      var jwt=google.decode(bearer.substring(7));
      check(jwt.getAudience().contains(config.required("DRAMA_GOOGLE_RTDN_AUDIENCE"))&&config.required("DRAMA_GOOGLE_RTDN_EMAIL").equals(jwt.getClaimAsString("email"))&&Boolean.TRUE.equals(jwt.getClaim("email_verified")),401,"INVALID_STORE_NOTIFICATION","通知身份不正确");
    }catch(Failure e){throw e;}catch(Exception e){throw new Failure(401,"INVALID_STORE_NOTIFICATION","通知认证失败");}
    var message=verifier.object(body.get("message"));String event=Objects.toString(message.get("messageId"),"");
    check(!event.isBlank()&&event.length()<=180,422,"INVALID_STORE_NOTIFICATION","通知标识不正确");
    if(db.exists("SELECT event_id FROM store_notification WHERE platform='GOOGLE' AND event_id=?",event))return Api.ok(Map.of());
    Map<String,Object> data;
    try{data=verifier.object(db.parse(new String(Base64.getDecoder().decode(message.get("data").toString()),java.nio.charset.StandardCharsets.UTF_8)));}
    catch(Exception e){throw new Failure(422,"INVALID_STORE_NOTIFICATION","通知数据不正确");}
    check(config.packageName().equals(data.get("packageName")),422,"STORE_APP_MISMATCH","通知应用不匹配");
    var n=verifier.object(data.getOrDefault("subscriptionNotification",data.getOrDefault("oneTimeProductNotification",data.get("voidedPurchaseNotification"))));
    if(n.get("purchaseToken")!=null){
      String token=n.get("purchaseToken").toString();
      var existing=db.list("SELECT s.*,p.google_product_id FROM store_purchase s JOIN store_product p ON p.id=s.product_id WHERE s.platform='GOOGLE' AND s.transaction_key=?",commerce.hash(token));
      if(!existing.isEmpty())deliver(verifier.google(token,commerce.product("GOOGLE",existing.getFirst().get("google_product_id").toString())));
      else {
        // RTDN can arrive before the client sends proof; subscription response contains the SKU.
        boolean sub=data.containsKey("subscriptionNotification");
        var remote=verifierRequest(token,sub);
        String sku=sub?Objects.toString(verifier.items(remote.get("lineItems")).getFirst().get("productId"),""):Objects.toString(verifier.items(remote.get("productLineItem")).getFirst().get("productId"),"");
        deliver(verifier.google(token,commerce.product("GOOGLE",sku)));
      }
    }
    db.update("INSERT IGNORE INTO store_notification(platform,event_id) VALUES('GOOGLE',?)",event);return Api.ok(Map.of());
  }
  Map<String,Object> verifierRequest(String token,boolean sub){try{return verifier.googleRequest("/purchases/"+(sub?"subscriptionsv2":"productsv2")+"/tokens/"+verifier.esc(token),"GET");}catch(Failure e){throw e;}catch(Exception e){throw new Failure(502,"STORE_VERIFY_FAILED","Google 通知处理失败，将由商店重试");}}
  void deliver(StoreVerifier.Verified v){
    var accounts=db.list("SELECT user_id FROM commerce_account WHERE account_token=?",v.accountToken());
    check(!accounts.isEmpty(),422,"PURCHASE_ACCOUNT_MISMATCH","交易尚未关联剧光账号");
    long uid=db.number(accounts.getFirst(),"user_id");commerce.grant(uid,v);commerce.finish(uid,v);
  }
  /** Retries acknowledgement/consumption and reconciles missed notifications without needing the app online. */
  @Scheduled(fixedDelay=60000,initialDelay=60000) public void reconcile(){
    var purchases=db.list("SELECT s.*,p.apple_product_id,p.google_product_id,p.kind FROM store_purchase s JOIN store_product p ON p.id=s.product_id WHERE s.next_sync_at<=UTC_TIMESTAMP(3) ORDER BY s.next_sync_at LIMIT 30");
    for(var p:purchases){
      if(!config.ready(p.get("platform").toString()))continue;
      try{
        String proof=crypto.decrypt((byte[])p.get("proof_cipher"));
        var verified=p.get("platform").equals("APPLE")?verifier.apple(proof,true):verifier.google(proof,commerce.product("GOOGLE",p.get("google_product_id").toString()));
        long uid=db.number(p,"user_id");commerce.grant(uid,verified);commerce.finish(uid,verified);
        if(verified.platform().equals("APPLE")&&verified.expiry()!=null)
          for(var current:verifier.appleSubscriptionStates(verified.transactionId())){commerce.grant(uid,current);commerce.finish(uid,current);}
        // Consumables remain auditable for refunds; subscriptions reconcile more frequently.
        if("CREDITS".equals(p.get("kind")))db.update("UPDATE store_purchase SET next_sync_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 6 HOUR) WHERE id=?",p.get("id"));
      }catch(Exception e){
        db.update("UPDATE store_purchase SET next_sync_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 10 MINUTE) WHERE id=?",p.get("id"));
        log.warn("Store reconciliation will retry purchase {} ({})",p.get("id"),e instanceof Failure f?f.code:e.getClass().getSimpleName());
      }
    }
    db.update("DELETE FROM identity_challenge WHERE expires_at<DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 DAY)");
  }
}
