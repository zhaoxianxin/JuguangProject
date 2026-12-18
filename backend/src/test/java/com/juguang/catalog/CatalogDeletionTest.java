package com.juguang.catalog;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.juguang.auth.Crypto;
import com.juguang.common.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class CatalogDeletionTest {
  Db db;Catalog catalog;
  @BeforeEach void setup(){
    db=mock(Db.class);catalog=spy(new Catalog(db,mock(Crypto.class)));
    when(db.number(anyMap(),anyString())).thenAnswer(x->((Number)((java.util.Map<?,?>)x.getArgument(0)).get(x.getArgument(1))).longValue());
    doNothing().when(catalog).audit(anyLong(),anyString(),anyString(),anyLong(),any());
  }
  @ParameterizedTest
  @ValueSource(strings={"DRAFT","SCHEDULED","OFFLINE","ARCHIVED"})
  void unlistedContentIsDeletedAndAllDeliveryPointersAreCleared(String state){
    when(db.one(anyString(),eq(99L))).thenReturn(Db.map("version",7,"status",state,"title","作品","scheduled_revision_id",42L));
    var result=(java.util.Map<?,?>)catalog.delete(99,7,5);
    assertEquals(true,result.get("deleted"));assertEquals(8L,result.get("version"));
    verify(db).one(contains("deleted_at IS NULL FOR UPDATE"),eq(99L));
    verify(db).update(argThat((String sql)->sql.contains("deleted_at=UTC_TIMESTAMP(3)") && sql.contains("live_revision_id=NULL") && sql.contains("scheduled_revision_id=NULL") && sql.contains("scheduled_publish_at=NULL") && sql.contains("scheduled_by=NULL") && sql.contains("delivery_version=delivery_version+1")),eq(99L));
    verify(catalog).audit(eq(5L),eq("catalog.delete"),eq("drama"),eq(99L),eq(Db.map("title","作品","previousStatus",state,"previousLiveRevisionId",null,"previousScheduledRevisionId",42L)));
  }
  @Test void publishedContentAndStaleDeletionRequestsAreRejected(){
    when(db.one(anyString(),eq(99L))).thenReturn(Db.map("version",7,"status","PUBLISHED"));
    assertEquals("CONTENT_NOT_DELETABLE",assertThrows(Failure.class,()->catalog.delete(99,7,5)).code);
    assertEquals("REVISION_CONFLICT",assertThrows(Failure.class,()->catalog.delete(99,6,5)).code);
    verify(db,never()).update(anyString(),eq(99L));
    verify(catalog,never()).audit(anyLong(),anyString(),anyString(),anyLong(),any());
  }
  @Test void aDeletedParentBlocksStaleRevisionActionsBeforeLockingTheRevision(){
    when(db.one("SELECT drama_id FROM content_revision WHERE id=?",4L)).thenReturn(Db.map("drama_id",99L));
    when(db.one("SELECT id FROM drama WHERE id=? AND deleted_at IS NULL FOR UPDATE",99L)).thenThrow(new Failure(404,"NOT_FOUND","作品不存在"));
    assertEquals(404,assertThrows(Failure.class,()->catalog.submit(4,0,5)).status);
    assertEquals(404,assertThrows(Failure.class,()->catalog.review(4,0,6,"APPROVE","核验通过")).status);
    assertEquals(404,assertThrows(Failure.class,()->catalog.addEpisode(4,1,"第1集",10,5)).status);
    verify(db,never()).one("SELECT * FROM content_revision WHERE id=? FOR UPDATE",4L);
  }
}
