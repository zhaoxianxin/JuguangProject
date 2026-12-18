package com.juguang.commerce;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static com.juguang.common.Db.map;
import com.juguang.common.*;
import com.juguang.auth.Crypto;
import com.juguang.catalog.Catalog;
import java.time.*;
import java.sql.Timestamp;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import org.flywaydb.core.Flyway;

/** Runs only against a dedicated disposable MySQL schema, never the development database. */
@EnabledIfEnvironmentVariable(named="DRAMA_COMMERCE_TEST_DB_URL",matches=".+")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class CommerceMysqlTest {
  Db db;Commerce commerce;TransactionTemplate tx;Crypto crypto;long admin,uid,drama;String account;
  @BeforeAll void database(){
    var ds=new DriverManagerDataSource(System.getenv("DRAMA_COMMERCE_TEST_DB_URL"),System.getenv("DRAMA_COMMERCE_TEST_DB_USER"),System.getenv("DRAMA_COMMERCE_TEST_DB_PASSWORD"));
    assertTrue(System.getenv("DRAMA_COMMERCE_TEST_DB_URL").contains("juguang_commerce_test_"));
    Flyway.configure().dataSource(ds).locations("classpath:db/migration").load().migrate();
    db=new Db(new JdbcTemplate(ds),new tools.jackson.databind.ObjectMapper());crypto=new Crypto();
    commerce=new Commerce(db,crypto,mock(StoreVerifier.class),mock(StoreConfig.class));
    tx=new TransactionTemplate(new DataSourceTransactionManager(ds));
    admin=db.id("INSERT INTO admin_user(username,password_hash,must_change_password) VALUES('commerce_test','unused',0)");
  }
  @BeforeEach void fixtures(){
    uid=db.id("INSERT INTO app_user(nickname) VALUES('test')");tx.execute(s->{commerce.register(uid);return null;});
    account=db.one("SELECT account_token FROM commerce_account WHERE user_id=?",uid).get("account_token").toString();
    drama=db.id("INSERT INTO drama(title,title_norm,content_type,created_by) VALUES('test','test','AI_ANIMATION',?)",admin);
  }
  Map<String,Object> episode(int no,int cost){return map("drama_id",drama,"episode_no",no,"is_free",false,"credit_cost",cost);}
  long balance(){return db.number(db.one("SELECT balance FROM commerce_account WHERE user_id=?",uid),"balance");}
  StoreVerifier.Verified purchase(String id,boolean refund,Instant expiry){return new StoreVerifier.Verified("APPLE",id,id,expiry==null?"id2":"id1",account,expiry,refund,1,"Sandbox",id,null,null,Instant.now());}
  void grant(StoreVerifier.Verified v){tx.execute(s->commerce.grant(uid,v));}
  void concurrently(Runnable action) throws Exception{
    try(var pool=Executors.newVirtualThreadPerTaskExecutor()){
      var futures=new ArrayList<Future<?>>();for(int i=0;i<8;i++)futures.add(pool.submit(action));for(var f:futures)f.get(20,TimeUnit.SECONDS);
    }
  }
  @Test void bothStoresShareDefaultSkusAndOnlySubscriptionsHaveBasePlans(){
    tx.executeWithoutResult(s->{
      db.update("UPDATE store_product SET enabled=TRUE");
      for(String platform:List.of("APPLE","GOOGLE")){
        var products=commerce.products(platform,false);
        assertEquals(List.of("id1","id2","id3","id4","id5"),
            products.stream().map(item->item.get("storeProductId")).toList());
        assertEquals("SUBSCRIPTION",products.getFirst().get("kind"));
        assertEquals("monthly",products.getFirst().get("basePlanId"));
        assertEquals(List.of(100L,300L,500L,1000L),products.stream().skip(1)
            .map(item->db.number(item,"credits")).toList());
        assertTrue(products.stream().skip(1).allMatch(item->item.get("basePlanId")==null));
        for(var item:products){
          var mapped=commerce.product(platform,item.get("storeProductId").toString());
          assertEquals(item.get("id"),mapped.get("id").toString());
        }
      }
      s.setRollbackOnly();
    });
  }
  @Test void creditDraftsAreLocalOnlyAndHaveNoCheckoutSku(){
    tx.executeWithoutResult(s->{
      db.update("UPDATE store_product SET enabled=FALSE,mapping_locked=FALSE WHERE kind='CREDITS'");
      var config=mock(StoreConfig.class);
      var local=new Commerce(db,crypto,mock(StoreVerifier.class),config);
      when(config.ready(anyString())).thenReturn(true);
      assertTrue(local.products("APPLE",true).isEmpty());
      when(config.value("DRAMA_LOCAL_MODE","false")).thenReturn("true");
      for(String platform:List.of("APPLE","GOOGLE")){
        assertTrue(local.products(platform,false).isEmpty());
        var tiers=local.products(platform,true);
        assertEquals(List.of(100L,300L,500L,1000L),tiers.stream().map(x->db.number(x,"credits")).toList());
        for(var t:tiers){
          assertEquals(true,t.get("preview"));
          assertEquals(false,t.get("available"));
          assertEquals("",t.get("storeProductId"));
          assertEquals(db.number(t,"credits"),((java.math.BigDecimal)t.get("referencePriceUsd")).movePointRight(2).longValueExact());
        }
      }
      db.update("UPDATE store_product SET mapping_locked=TRUE WHERE code='credits_300'");
      assertEquals(3,local.products("APPLE",true).size());
      s.setRollbackOnly();
    });
  }
  @Test void eachEnabledCreditTierGrantsItsConfiguredAmountOnce(){
    tx.executeWithoutResult(s->{
      for(int amount:List.of(300,500,1000)){
        String sku="test_"+amount;
        db.update("UPDATE store_product SET apple_product_id=?,enabled=TRUE,mapping_locked=TRUE WHERE code=?",sku,"credits_"+amount);
        long before=balance();
        var v=new StoreVerifier.Verified("APPLE",sku,sku,sku,account,null,false,1,"Sandbox",sku,null,null,Instant.now());
        commerce.grant(uid,v);commerce.grant(uid,v);
        assertEquals(before+amount,balance());
      }
      s.setRollbackOnly();
    });
  }
  @Test void referralIsOnlyForTheFirstRegistration() throws Exception {
    db.update("INSERT INTO invite_profile(user_id,invite_code) VALUES(?,?)",uid,"MLSK89AV");
    long fresh = db.id("INSERT INTO app_user(nickname) VALUES('invited')");
    concurrently(()->tx.execute(s->{ commerce.register(fresh,"MLSK89AV");return null;}));
    assertEquals(110,balance());
    tx.executeWithoutResult(s->commerce.register(uid,"MLSK89AV"));
    tx.executeWithoutResult(s->commerce.register(fresh,"BADCODE"));
    assertEquals(110,balance());
    assertEquals(1,db.number(db.one("SELECT COUNT(*) n FROM registration_invite WHERE inviter_id=?",uid),"n"));
    assertEquals(100,db.number(db.one("SELECT balance FROM commerce_account WHERE user_id=?",fresh),"balance"));
  }
  @Test void registrationBonusIsOnceOnlyUnderConcurrentLogins() throws Exception{
    concurrently(()->tx.execute(s->{commerce.register(uid);return null;}));
    assertEquals(100,balance());assertEquals(1,db.number(db.one("SELECT COUNT(*) n FROM credit_ledger WHERE user_id=? AND reason='WELCOME'",uid),"n"));
  }
  @Test void loginsAndPurchaseCallbacksUseTheSameLockOrder() throws Exception {
    var v=purchase(UUID.randomUUID().toString(),false,null);
    var count=new java.util.concurrent.atomic.AtomicInteger();
    concurrently(()->tx.execute(s->{
      if(count.getAndIncrement()%2==0){db.update("UPDATE app_user SET nickname='returning' WHERE id=?",uid);commerce.register(uid);}
      else commerce.grant(uid,v);
      return null;
    }));assertEquals(200,balance());
  }
  @Test void concurrentUnlockAndRevisedEpisodeAreChargedOnlyOnce() throws Exception{
    var charges = new java.util.concurrent.atomic.AtomicLong();
    concurrently(()->{
      var result = (Map<?,?>)tx.execute(s->commerce.unlock(uid,episode(2,10)));
      charges.addAndGet(((Number)result.get("chargedCredits")).longValue());
    });
    assertEquals(10L,charges.get());
    assertEquals(1,db.number(db.one("SELECT COUNT(*) n FROM credit_ledger WHERE user_id=? AND reason='EPISODE_UNLOCK'",uid),"n"));
    assertEquals(90,balance());
    tx.execute(s->commerce.unlock(uid,episode(2,30)));assertEquals(90,balance());
    assertEquals(1,db.number(db.one("SELECT COUNT(*) n FROM episode_unlock WHERE user_id=?",uid),"n"));
  }
  @Test void redeemedEpisodeSurvivesMembershipExpiryAndZeroBalance(){
    tx.execute(s->commerce.unlock(uid,episode(2,100)));
    assertEquals(0,balance());
    grant(purchase(UUID.randomUUID().toString(),false,Instant.now().plusSeconds(100)));
    db.update("UPDATE store_purchase SET expires_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE user_id=?",uid);
    assertFalse(commerce.member(uid));
    assertDoesNotThrow(()->commerce.requireWatch(uid,episode(2,150)));
    var retry=(Map<?,?>)tx.execute(s->commerce.unlock(uid,episode(2,150)));
    assertEquals(0,retry.get("chargedCredits"));
    assertEquals(0,balance());
    assertEquals(402,assertThrows(Failure.class,()->commerce.requireWatch(uid,episode(3,10))).status);
  }
  @Test void insufficientBalanceRollsBackAndLockedVideoIsDenied(){
    assertEquals("INSUFFICIENT_CREDITS",assertThrows(Failure.class,()->tx.execute(s->commerce.unlock(uid,episode(2,101)))).code);
    assertEquals(100,balance());assertEquals(402,assertThrows(Failure.class,()->commerce.requireWatch(uid,episode(2,10))).status);
    assertEquals(401,assertThrows(Failure.class,()->commerce.requireWatch(0,episode(2,10))).status);
    var free=episode(1,0);free.put("is_free",true);assertDoesNotThrow(()->commerce.requireWatch(0,free));
  }
  @Test void activeMembershipDoesNotSpendCreditsAndExpiryTakesEffect(){
    var v=purchase(UUID.randomUUID().toString(),false,Instant.now().plusSeconds(100));grant(v);
    assertDoesNotThrow(()->commerce.requireWatch(uid,episode(2,10)));tx.execute(s->commerce.unlock(uid,episode(2,10)));assertEquals(100,balance());
    db.update("UPDATE store_purchase SET expires_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE user_id=?",uid);
    assertEquals(402,assertThrows(Failure.class,()->commerce.requireWatch(uid,episode(2,10))).status);
  }
  @Test void verifiedPurchaseReplayCannotCreditTwiceOrMoveToAnotherAccount() throws Exception{
    var v=purchase(UUID.randomUUID().toString(),false,null);concurrently(()->grant(v));assertEquals(200,balance());
    long other=db.id("INSERT INTO app_user(nickname) VALUES('other')");tx.execute(s->{commerce.register(other);return null;});
    assertEquals("PURCHASE_ACCOUNT_MISMATCH",assertThrows(Failure.class,()->tx.execute(s->commerce.grant(other,v))).code);
    String otherToken=db.one("SELECT account_token FROM commerce_account WHERE user_id=?",other).get("account_token").toString();
    var tampered=new StoreVerifier.Verified("APPLE",v.transactionId(),v.originalId(),v.productId(),otherToken,null,false,1,"Sandbox",v.proof(),null,null,v.purchaseTime());
    assertEquals("PURCHASE_ACCOUNT_MISMATCH",assertThrows(Failure.class,()->tx.execute(s->commerce.grant(other,tampered))).code);
  }
  @Test void refundsAfterSpendingCreateDebtAndCannotBeReplayed(){
    String id=UUID.randomUUID().toString();grant(purchase(id,false,null));tx.execute(s->commerce.unlock(uid,episode(2,150)));assertEquals(50,balance());
    grant(purchase(id,true,null));grant(purchase(id,true,null));grant(purchase(id,false,null));assertEquals(-50,balance());
    assertEquals("INSUFFICIENT_CREDITS",assertThrows(Failure.class,()->tx.execute(s->commerce.unlock(uid,episode(3,10)))).code);
    // Previously purchased episodes remain unlocked even after a balance adjustment.
    assertDoesNotThrow(()->commerce.requireWatch(uid,episode(2,150)));
  }
  @Test void enabledMappingCannotChangeAfterDisablingBeforeCallbackArrives(){
    var row=db.one("SELECT id,version FROM store_product WHERE code='credits_100'");
    long id=db.number(row,"id"),version=db.number(row,"version");
    var p=new Commerce.Product("credits_100","100积分","CREDITS",new java.math.BigDecimal("1.00"),100,"id2","id2",null,true,version);
    tx.execute(s->commerce.save(id,p,admin));
    var disabled=new Commerce.Product(p.code(),p.name(),p.kind(),p.priceUsd(),p.credits(),p.appleProductId(),p.googleProductId(),null,false,version+1);
    tx.execute(s->commerce.save(id,disabled,admin));
    var changed=new Commerce.Product(p.code(),p.name(),p.kind(),p.priceUsd(),200,p.appleProductId(),p.googleProductId(),null,false,version+2);
    assertEquals("PRODUCT_IN_USE",assertThrows(Failure.class,()->tx.execute(s->commerce.save(id,changed,admin))).code);
  }
  @Test void olderGracePeriodCannotReviveRefundedRenewalArrivingOutOfOrder(){
    String chain=UUID.randomUUID().toString();
    var latest=new StoreVerifier.Verified("APPLE",chain+"-new",chain,"id1",account,Instant.now().plusSeconds(100),true,1,"Sandbox",chain+"-new",null,null,Instant.now());
    grant(latest);
    var previous=new StoreVerifier.Verified("APPLE",chain+"-old",chain,latest.productId(),account,Instant.now().plusSeconds(200),false,1,"Sandbox",chain+"-old",null,null,Instant.now().minusSeconds(1000));
    grant(previous);assertFalse(commerce.member(uid));
  }
  @Test void catalogDefaultsAndOverridesPersistInRevision(){
    long rid=db.id("INSERT INTO content_revision(drama_id,revision_no,title,description,license_start,license_end,allowed_regions,ai_status,ai_disclosure_text,content_snapshot,content_type,category_ids,created_by) VALUES(?,1,'test','test',UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 YEAR),'[\"CN\"]','DECLARED','AI','{}','AI_ANIMATION','[]',?)",drama,admin);
    long asset=db.id("INSERT INTO media_asset(kind,status,storage_key,sha256,size_bytes,mime_type,duration_ms,created_by) VALUES('VIDEO','READY','test',?,1,'video/mp4',1000,?)",crypto.hash(UUID.randomUUID().toString()),admin);
    Catalog c=new Catalog(db,crypto);
    tx.execute(s->c.addEpisode(rid,1,"第1集",asset,admin,null,null));
    tx.execute(s->c.addEpisode(rid,2,"第2集",asset,admin,null,null));
    var first=db.one("SELECT * FROM episode WHERE revision_id=? AND episode_no=1",rid);assertTrue(Commerce.flag(first.get("is_free")));assertEquals(0,db.number(first,"credit_cost"));
    var second=db.one("SELECT * FROM episode WHERE revision_id=? AND episode_no=2",rid);assertFalse(Commerce.flag(second.get("is_free")));assertEquals(10,db.number(second,"credit_cost"));
    tx.execute(s->c.updateEpisode(rid,db.number(second,"id"),2,2,"免费第二集",asset,admin,true,0));
    assertTrue(Commerce.flag(db.one("SELECT is_free FROM episode WHERE id=?",second.get("id")).get("is_free")));
  }
}
