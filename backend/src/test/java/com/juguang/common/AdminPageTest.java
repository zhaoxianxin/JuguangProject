package com.juguang.common;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.*;

class AdminPageTest {
  Db db;
  @BeforeEach void setup(){
    db=mock(Db.class);
    when(db.number(anyMap(),eq("n"))).thenAnswer(x->((Number)((Map<?,?>)x.getArgument(0)).get("n")).longValue());
  }
  @Test void secondPageUsesBoundOffsetAndUntruncatedTotal(){
    when(db.one("count WHERE status=?","DRAFT")).thenReturn(Db.map("n",245L));
    when(db.list("rows WHERE status=? ORDER BY id DESC LIMIT ? OFFSET ?","DRAFT",20,20L)).thenReturn(List.of(Db.map("id",225L)));
    var page=(Map<?,?>)AdminPage.query(db,new AdminPage.Query(2,20),"rows WHERE status=? ORDER BY id DESC","count WHERE status=?",100,rows->rows,"DRAFT");
    assertEquals(245L,page.get("total"));assertEquals(13,page.get("totalPages"));assertEquals(2,page.get("page"));
    assertEquals(List.of(Db.map("id",225L)),page.get("items"));
  }
  @Test void deletedLastPageClampsToTheLastExistingPage(){
    when(db.one("count")).thenReturn(Db.map("n",20L));
    var page=(Map<?,?>)AdminPage.query(db,new AdminPage.Query(2,20),"rows","count",100,rows->rows);
    assertEquals(1,page.get("page"));verify(db).list("rows LIMIT ? OFFSET ?",20,0L);
  }
  @Test void emptyListStillHasOneNavigablePageAndLegacyShapeStaysAnArray(){
    when(db.one("count")).thenReturn(Db.map("n",0L));
    var page=(Map<?,?>)AdminPage.query(db,new AdminPage.Query(99,null),"rows","count",100,rows->rows);
    assertEquals(10,page.get("pageSize"));assertEquals(0L,page.get("total"));assertEquals(1,page.get("totalPages"));assertEquals(1,page.get("page"));
    assertTrue(AdminPage.query(db,new AdminPage.Query(null,null),"rows","count",100,rows->rows) instanceof List);
    verify(db).list("rows LIMIT 100");
  }
  @Test void invalidPaginationIsRejected(){
    for(int size:List.of(-1,0,101))assertEquals(400,assertThrows(Failure.class,()->AdminPage.query(db,new AdminPage.Query(1,size),"rows","count",100,rows->rows)).status);
    assertEquals(400,assertThrows(Failure.class,()->AdminPage.query(db,new AdminPage.Query(0,20),"rows","count",100,rows->rows)).status);
  }
}
