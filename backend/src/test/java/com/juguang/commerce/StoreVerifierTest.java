package com.juguang.commerce;

import com.juguang.common.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static com.juguang.common.Db.map;

class StoreVerifierTest {
  static class Google extends StoreVerifier{
    Map<String,Object> response;int posts=0;
    Google(Map<String,Object> response){super(new StoreConfig(),mock(Db.class));this.response=response;}
    @Override Map<String,Object> googleRequest(String path,String method){if(method.equals("POST"))posts++;return response;}
  }
  Map<String,Object> credits(){return map("kind","CREDITS","google_product_id","id2");}
  Map<String,Object> product(String state,int quantity,int refundable){return map("purchaseCompletionTime","2026-12-15T00:00:00Z","purchaseStateContext",map("purchaseState",state),"obfuscatedExternalAccountId","account-uuid","productLineItem",List.of(map("productId","id2","productOfferDetails",map("quantity",quantity,"refundableQuantity",refundable,"consumptionState","CONSUMPTION_STATE_YET_TO_BE_CONSUMED"))));}
  @Test void productV2UsesVerifiedAccountAndRefundableState(){
    var verified=new Google(product("PURCHASED",1,1)).google("server-token",credits());
    assertFalse(verified.revoked());assertEquals("account-uuid",verified.accountToken());assertEquals("server-token",verified.transactionId());
    assertTrue(new Google(product("CANCELLED",1,0)).google("server-token",credits()).revoked());
    assertTrue(new Google(product("PURCHASED",1,0)).google("server-token",credits()).revoked());
  }
  @Test void pendingPaymentsAndUnsupportedMultiQuantityNeverGrant(){
    assertEquals("PURCHASE_PENDING",assertThrows(Failure.class,()->new Google(product("PENDING",1,1)).google("token",credits())).code);
    assertEquals("UNSUPPORTED_QUANTITY",assertThrows(Failure.class,()->new Google(product("PURCHASED",2,2)).google("token",credits())).code);
  }
  @Test void skuMustMatchTheStoreResponse(){
    var p=credits();p.put("google_product_id","another-product");
    assertEquals("STORE_PRODUCT_MISMATCH",assertThrows(Failure.class,()->new Google(product("PURCHASED",1,1)).google("token",p)).code);
  }
  @Test void subscriptionPlanAndStateComeFromGoogle(){
    var p=map("kind","SUBSCRIPTION","google_product_id","id1","google_base_plan_id","monthly");
    var r=map("startTime","2026-12-15T00:00:00Z","subscriptionState","SUBSCRIPTION_STATE_CANCELED","externalAccountIdentifiers",map("obfuscatedExternalAccountId","account-uuid"),"lineItems",List.of(map("productId","id1","expiryTime","2030-01-01T00:00:00Z","offerDetails",map("basePlanId","monthly"))));
    var verified=new Google(r).google("token",p);assertFalse(verified.revoked());assertEquals("2030-01-01T00:00:00Z",verified.expiry().toString());
    r.put("subscriptionState","SUBSCRIPTION_STATE_ON_HOLD");assertTrue(new Google(r).google("token",p).revoked());
    r.put("subscriptionState","SUBSCRIPTION_STATE_PENDING");assertEquals("PURCHASE_PENDING",assertThrows(Failure.class,()->new Google(r).google("token",p)).code);
    r.put("subscriptionState","SUBSCRIPTION_STATE_ACTIVE");p.put("google_base_plan_id","yearly");assertEquals("STORE_PRODUCT_MISMATCH",assertThrows(Failure.class,()->new Google(r).google("token",p)).code);
  }
  @Test void alreadyConsumedGoogleProductIsNotConsumedAgain(){
    var response=product("PURCHASED",1,1);
    @SuppressWarnings("unchecked") var line=(Map<String,Object>)((List<?>)response.get("productLineItem")).getFirst();
    @SuppressWarnings("unchecked") var details=(Map<String,Object>)line.get("productOfferDetails");
    details.put("consumptionState","CONSUMPTION_STATE_CONSUMED");
    var verified=new Google(response);verified.completeGoogle("token",credits());assertEquals(0,verified.posts);
    details.put("consumptionState","CONSUMPTION_STATE_YET_TO_BE_CONSUMED");verified.completeGoogle("token",credits());assertEquals(1,verified.posts);
  }
  @Test void forgedAppleProofAndNotificationAreRejected(){
    var verifier=new StoreVerifier(new StoreConfig(),mock(Db.class));
    assertEquals("INVALID_STORE_PROOF",assertThrows(Failure.class,()->verifier.decodeApple("forged.transaction.proof")).code);
    assertEquals("INVALID_STORE_NOTIFICATION",assertThrows(Failure.class,()->verifier.notification("forged.notification.proof")).code);
  }
}
