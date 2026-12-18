package com.juguang.admin;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.juguang.catalog.Catalog;
import com.juguang.common.*;
import com.juguang.media.Media;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
class AppPackagesTest {
  Db db;AppPackages service;
  @BeforeEach void setup(){
    db=mock(Db.class);service=new AppPackages(db,mock(Media.class),mock(Catalog.class));
    when(db.number(anyMap(),anyString())).thenAnswer(x->((Number)((java.util.Map<?,?>)x.getArgument(0)).get(x.getArgument(1))).longValue());
  }
  @Test void mixedRolesCannotReviewTheirOwnUploadOrSubmission(){
    when(db.one(anyString(),anyLong())).thenReturn(Db.map("version",2,"status","SUBMITTED","created_by",10,"submitted_by",11));
    assertEquals("SELF_REVIEW_FORBIDDEN",assertThrows(Failure.class,()->service.review(1,2,true,"",10)).code);
    assertEquals("SELF_REVIEW_FORBIDDEN",assertThrows(Failure.class,()->service.review(1,2,true,"",11)).code);
    verify(db,never()).update(anyString(),any());
  }
  @Test void editorCanManageTeamDraftAndAuditUsesActualActor(){
    when(db.one(anyString(),anyLong())).thenReturn(Db.map("version",0,"status","DRAFT","created_by",10,"version_name","2"));
    assertDoesNotThrow(()->service.edit(1,0,"2","notes",20));
    verify(db).update(contains("UPDATE app_package SET notes"),eq("notes"),eq(1L));
    verify(service.catalog).audit(eq(20L),eq("app-package.edit"),eq("app_package"),eq(1L),anyMap());
  }
  @Test void parsedPackageVersionCannotBeRenamed(){
    when(db.one(anyString(),anyLong())).thenReturn(Db.map("version",0,"status","DRAFT","version_name","1.0.1"));
    assertEquals("IMMUTABLE_PACKAGE_VERSION",assertThrows(Failure.class,()->service.edit(1,0,"1.0.2","notes",20)).code);
  }
  @ParameterizedTest
  @ValueSource(strings={"DRAFT","SUBMITTED","REJECTED","OFFLINE"})
  void editorCanDeleteEveryUnpublishedStateAndPreserveAudit(String state){
    when(db.one(anyString(),anyLong())).thenReturn(Db.map("version",2,"status",state));
    service.delete(1,2,20);
    verify(db).one(contains("FOR UPDATE"),eq(1L));
    verify(db).update(contains("SET deleted_at=UTC_TIMESTAMP(3),version=version+1"),eq(1L));
    verify(service.catalog).audit(eq(20L),eq("app-package.delete"),eq("app_package"),eq(1L),eq(Db.map("previousStatus",state)));
  }
  @Test void staleVersionAndPublishedEditsAreRejected(){
    when(db.one(anyString(),anyLong())).thenReturn(Db.map("version",3,"status","PUBLISHED","created_by",10));
    assertEquals("REVISION_CONFLICT",assertThrows(Failure.class,()->service.delete(1,2,10)).code);
    assertEquals("PACKAGE_NOT_DELETABLE",assertThrows(Failure.class,()->service.delete(1,3,10)).code);
    assertEquals("PACKAGE_NOT_EDITABLE",assertThrows(Failure.class,()->service.edit(1,3,"2","notes",10)).code);
    verifyNoInteractions(service.catalog);
  }
}
