package com.juguang.commerce;

import com.juguang.common.*;
import com.apple.itunes.storekit.client.AppStoreServerAPIClient;
import com.apple.itunes.storekit.model.*;
import com.apple.itunes.storekit.verification.SignedDataVerifier;
import com.nimbusds.jose.*;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jwt.*;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.security.*;
import java.security.spec.*;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import static com.juguang.common.Failure.check;

/** No client-supplied price, expiry, credit amount or success flag is trusted. */
@Service
public class StoreVerifier {
  final StoreConfig config; final Db db;
  final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
  private String oauthToken; private Instant oauthExpiry=Instant.EPOCH;
  public StoreVerifier(StoreConfig c,Db d){config=c;db=d;}
  public record Verified(String platform,String transactionId,String originalId,String productId,
    String accountToken,Instant expiry,boolean revoked,int quantity,String environment,String proof,
    String basePlanId,String linkedToken,Instant purchaseTime) {}
  Environment environment(){return "Production".equals(config.value("DRAMA_APPLE_ENVIRONMENT","Sandbox"))?Environment.PRODUCTION:Environment.SANDBOX;}
  SignedDataVerifier appleVerifier() throws Exception {
    var streams=new HashSet<InputStream>();
    try {
      String paths=config.value("DRAMA_APPLE_ROOT_CA_PATHS","");
      if(paths.isBlank()){
        for(String file:java.util.List.of("AppleRootCA-G2.cer","AppleRootCA-G3.cer")){
          try(var input=getClass().getResourceAsStream("/certificates/"+file)){
            if(input==null)throw new IllegalStateException("Apple trust root missing");
            streams.add(new ByteArrayInputStream(input.readAllBytes()));
          }
        }
      }else for(String file:paths.split(","))streams.add(new ByteArrayInputStream(Files.readAllBytes(Path.of(file.strip()))));
      String app=config.value("DRAMA_APPLE_APP_ID","");
      check(environment()!=Environment.PRODUCTION || !app.isBlank(),503,"STORE_NOT_CONFIGURED","生产环境缺少 Apple App ID");
      return new SignedDataVerifier(streams,config.bundle(),app.isBlank()?null:Long.valueOf(app),environment(),true);
    } finally {for(var s:streams)s.close();}
  }
  AppStoreServerAPIClient appleClient(){return new AppStoreServerAPIClient(config.file("DRAMA_APPLE_KEY_PATH"),
    config.required("DRAMA_APPLE_KEY_ID"),config.required("DRAMA_APPLE_ISSUER_ID"),config.bundle(),environment());}
  public JWSTransactionDecodedPayload decodeApple(String proof) {
    try{return appleVerifier().verifyAndDecodeTransaction(proof);}
    catch(Failure e){throw e;}catch(Exception e){throw new Failure(422,"INVALID_STORE_PROOF","苹果交易签名校验失败");}
  }
  public ResponseBodyV2DecodedPayload notification(String proof){
    try{return appleVerifier().verifyAndDecodeNotification(proof);}
    catch(Failure e){throw e;}catch(Exception e){throw new Failure(422,"INVALID_STORE_NOTIFICATION","苹果通知签名校验失败");}
  }
  public Verified apple(String transactionOrJws,boolean isId) {
    try {
      String id=isId?transactionOrJws:decodeApple(transactionOrJws).getTransactionId();
      var client=appleClient();
      var t=decodeApple(client.getTransactionInfo(id).getSignedTransactionInfo());
      // Always use current server state; stale JWS cannot revive a refunded transaction.
      check(config.bundle().equals(t.getBundleId()),422,"STORE_APP_MISMATCH","交易不属于此应用");
      check(Set.of("Consumable","Auto-Renewable Subscription").contains(t.getRawType()),422,"STORE_PRODUCT_MISMATCH","只支持消耗型积分或自动续费订阅");
      return new Verified("APPLE",t.getTransactionId(),t.getOriginalTransactionId(),t.getProductId(),
        t.getAppAccountToken()==null?null:t.getAppAccountToken().toString(),
        t.getExpiresDate()==null?null:Instant.ofEpochMilli(t.getExpiresDate()),t.getRevocationDate()!=null || Boolean.TRUE.equals(t.getIsUpgraded()),
        t.getQuantity()==null?1:t.getQuantity(),environment().toString(),t.getTransactionId(),null,null,Instant.ofEpochMilli(t.getPurchaseDate()));
    }catch(Failure e){throw e;}catch(Exception e){throw new Failure(502,"STORE_VERIFY_FAILED","苹果商店暂不可用，请稍后恢复购买");}
  }
  public java.util.List<Verified> appleSubscriptionStates(String transactionId) {
    try {
      var result=new java.util.ArrayList<Verified>();
      var response=appleClient().getAllSubscriptionStatuses(transactionId,null);
      if(response.getData()==null)return result;
      for(var group:response.getData())for(var latest:group.getLastTransactions()){
        var t=decodeApple(latest.getSignedTransactionInfo());
        var state=apple(t.getTransactionId(),true);
        boolean valid=java.util.Set.of(1,4).contains(latest.getRawStatus());
        Instant expiry=state.expiry();
        if(java.util.Objects.equals(latest.getRawStatus(),4)&&latest.getSignedRenewalInfo()!=null){
          var renewal=appleVerifier().verifyAndDecodeRenewalInfo(latest.getSignedRenewalInfo());
          if(renewal.getGracePeriodExpiresDate()!=null)expiry=Instant.ofEpochMilli(renewal.getGracePeriodExpiresDate());
        }
        result.add(new Verified(state.platform(),state.transactionId(),state.originalId(),state.productId(),state.accountToken(),expiry,state.revoked()||!valid,state.quantity(),state.environment(),state.proof(),null,null,state.purchaseTime()));
      }
      return result;
    }catch(Failure e){throw e;}catch(Exception e){throw new Failure(502,"STORE_VERIFY_FAILED","苹果订阅状态同步失败，将自动重试");}
  }
  String esc(String text){return URLEncoder.encode(text,java.nio.charset.StandardCharsets.UTF_8).replace("+","%20");}
  @SuppressWarnings("unchecked") Map<String,Object> object(Object o){return o instanceof Map<?,?>?(Map<String,Object>)o:new HashMap<>();}
  @SuppressWarnings("unchecked") List<Map<String,Object>> items(Object o){return o instanceof List<?>?(List<Map<String,Object>>)o:List.of();}
  synchronized String googleAccess() throws Exception {
    if(oauthExpiry.isAfter(Instant.now().plusSeconds(60)))return oauthToken;
    var key=object(db.parse(config.file("DRAMA_GOOGLE_SERVICE_ACCOUNT_PATH")));
    String pem=key.get("private_key").toString().replaceAll("-----[A-Z ]+-----","").replaceAll("\\s","");
    var privateKey=(java.security.interfaces.RSAPrivateKey)KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(pem)));
    var now=Instant.now();
    var jwt=new SignedJWT(new JWSHeader(JWSAlgorithm.RS256),new JWTClaimsSet.Builder().issuer(key.get("client_email").toString())
      .audience("https://oauth2.googleapis.com/token").claim("scope","https://www.googleapis.com/auth/androidpublisher")
      .issueTime(Date.from(now)).expirationTime(Date.from(now.plusSeconds(3600))).build());
    jwt.sign(new RSASSASigner(privateKey));
    var request=HttpRequest.newBuilder(URI.create("https://oauth2.googleapis.com/token")).timeout(Duration.ofSeconds(20))
      .header("Content-Type","application/x-www-form-urlencoded").POST(HttpRequest.BodyPublishers.ofString("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion="+esc(jwt.serialize()))).build();
    var response=http.send(request,HttpResponse.BodyHandlers.ofString());
    check(response.statusCode()==200,502,"STORE_VERIFY_FAILED","Google 商店认证暂不可用");
    var body=object(db.parse(response.body()));oauthToken=body.get("access_token").toString();oauthExpiry=now.plusSeconds(((Number)body.get("expires_in")).longValue());return oauthToken;
  }
  Map<String,Object> googleRequest(String path,String method) throws Exception {
    var request=HttpRequest.newBuilder(URI.create("https://androidpublisher.googleapis.com/androidpublisher/v3/applications/"+esc(config.packageName())+path))
      .timeout(Duration.ofSeconds(20)).header("Authorization","Bearer "+googleAccess());
    if(method.equals("POST"))request.header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString("{}"));else request.GET();
    var response=http.send(request.build(),HttpResponse.BodyHandlers.ofString());
    check(response.statusCode()>=200&&response.statusCode()<300,502,"STORE_VERIFY_FAILED","Google 交易校验暂不可用");
    return response.body().isBlank()?Map.of():object(db.parse(response.body()));
  }
  public Verified google(String token,Map<String,Object> product) {
    try {
      String sku=Objects.toString(product.get("google_product_id"),"");boolean subscription="SUBSCRIPTION".equals(product.get("kind"));
      if(subscription){
        var r=googleRequest("/purchases/subscriptionsv2/tokens/"+esc(token),"GET");
        var line=items(r.get("lineItems")).stream().filter(x->sku.equals(x.get("productId"))).findFirst().orElseThrow(()->new Failure(422,"STORE_PRODUCT_MISMATCH","订阅商品不匹配"));
        String state=Objects.toString(r.get("subscriptionState"),"");
        check(!state.equals("SUBSCRIPTION_STATE_PENDING"),409,"PURCHASE_PENDING","付款尚在处理中");
        String plan=Objects.toString(object(line.get("offerDetails")).get("basePlanId"),"");
        check(Objects.equals(product.get("google_base_plan_id"),plan),422,"STORE_PRODUCT_MISMATCH","订阅基础方案不匹配");
        var expiry=Instant.parse(line.get("expiryTime").toString());
        boolean revoked=!Set.of("SUBSCRIPTION_STATE_ACTIVE","SUBSCRIPTION_STATE_IN_GRACE_PERIOD","SUBSCRIPTION_STATE_CANCELED").contains(state);
        return new Verified("GOOGLE",token,token,sku,Objects.toString(object(r.get("externalAccountIdentifiers")).get("obfuscatedExternalAccountId"),null),expiry,revoked,1,
          r.containsKey("testPurchase")?"Sandbox":"Production",token,plan,Objects.toString(r.get("linkedPurchaseToken"),null),Instant.parse(r.get("startTime").toString()));
      }
      var r=googleRequest("/purchases/productsv2/tokens/"+esc(token),"GET");
      String state=Objects.toString(object(r.get("purchaseStateContext")).get("purchaseState"),"");
      check(!state.equals("PENDING"),409,"PURCHASE_PENDING","付款尚在处理中");
      var line=items(r.get("productLineItem")).stream().filter(x->sku.equals(x.get("productId"))).findFirst().orElseThrow(()->new Failure(422,"STORE_PRODUCT_MISMATCH","积分商品不匹配"));
      var details=object(line.get("productOfferDetails"));
      int quantity=((Number)details.getOrDefault("quantity",1)).intValue();
      int refundable=((Number)details.getOrDefault("refundableQuantity",quantity)).intValue();
      // App supports quantity=1. Partial/multi-quantity products must not silently over-credit.
      check(quantity==1,422,"UNSUPPORTED_QUANTITY","暂不支持多数量购买");
      return new Verified("GOOGLE",token,token,sku,Objects.toString(r.get("obfuscatedExternalAccountId"),null),null,!state.equals("PURCHASED")||refundable==0,
        quantity,r.containsKey("testPurchaseContext")?"Sandbox":"Production",token,null,null,r.get("purchaseCompletionTime")==null?Instant.EPOCH:Instant.parse(r.get("purchaseCompletionTime").toString()));
    }catch(Failure e){throw e;}catch(Exception e){throw new Failure(502,"STORE_VERIFY_FAILED","Google 商店暂不可用，请稍后恢复购买");}
  }
  public void completeGoogle(String token,Map<String,Object> product){
    try {
      String sku=esc(product.get("google_product_id").toString());
      if("SUBSCRIPTION".equals(product.get("kind"))){
        var r=googleRequest("/purchases/subscriptionsv2/tokens/"+esc(token),"GET");
        if(!"ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED".equals(r.get("acknowledgementState")))googleRequest("/purchases/subscriptions/"+sku+"/tokens/"+esc(token)+":acknowledge","POST");
      }else{
        var r=googleRequest("/purchases/productsv2/tokens/"+esc(token),"GET");
        boolean consumed=items(r.get("productLineItem")).stream().allMatch(x->"CONSUMPTION_STATE_CONSUMED".equals(object(x.get("productOfferDetails")).get("consumptionState")));
        if(!consumed)googleRequest("/purchases/products/"+sku+"/tokens/"+esc(token)+":consume","POST");
      }
    }catch(Failure e){throw e;}catch(Exception e){throw new Failure(502,"STORE_FINISH_FAILED","交易已到账，商店确认将自动重试");}
  }
}
