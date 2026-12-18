package com.juguang.admin;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.juguang.common.*;
import com.juguang.media.Media;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.file.*;
import java.sql.Timestamp;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.ObjectMapper;
class MobileUpdateTest {
  @TempDir Path dir;
  MobileUpdateController controller;Db db;HttpServletRequest request;
  @BeforeEach void setup(){
    var media=mock(Media.class);db=mock(Db.class);request=mock(HttpServletRequest.class);
    when(request.getRequestURL()).thenReturn(new StringBuffer("http://127.0.0.1:8080/api/v1/mobile-updates"));
    when(media.path(anyString())).thenAnswer(call->dir.resolve(call.getArgument(0,String.class)));
    when(db.json(any())).thenAnswer(call->new ObjectMapper().writeValueAsString(call.getArgument(0,Object.class)));
    controller=new MobileUpdateController(media,db,"");
  }
  @Test void noPublishedUpdateReturnsProtocol204AndIgnoresOldFilesystemManifest() throws Exception {
    var path=dir.resolve("mobile-updates/v1/ios/current.json");Files.createDirectories(path.getParent());Files.writeString(path,"{}");
    var response=controller.manifest("ios","v1",null,"1",request);
    assertEquals(204,response.getStatusCode().value());assertNull(response.getBody());
    assertEquals("1",response.getHeaders().getFirst("expo-protocol-version"));
    verify(db).list(contains("p.status='PUBLISHED'"),eq("v1"),eq("ios"));
  }
  @Test void latestDatabaseManifestUsesServerAssetUrlsAndCurrentIdReturns204() {
    var sha="a".repeat(64);var content=Db.map("launchAsset",Db.map("sha256",sha,"key","b".repeat(32),"fileExtension",".bundle","contentType","application/javascript"),"assets",List.of());
    when(db.parse("descriptor")).thenReturn(Db.map("content",content,"expoConfig",Map.of("name","剧光")));
    when(db.list(anyString(),eq("v1"),eq("android"))).thenReturn(List.of(Db.map("update_id","uuid","descriptor","descriptor","published_at",Timestamp.from(java.time.Instant.parse("2026-12-11T00:00:00Z")))));
    var result=controller.manifest("android","v1",null,"1",request);assertEquals(200,result.getStatusCode().value());
    var decoded=(Map<?,?>)new ObjectMapper().readValue(result.getBody().toString(),Map.class);
    var launch=(Map<?,?>)decoded.get("launchAsset");assertEquals("http://127.0.0.1:8080/api/v1/mobile-update-assets/"+sha,launch.get("url"));
    assertEquals(Base64.getUrlEncoder().withoutPadding().encodeToString(HexFormat.of().parseHex(sha)),launch.get("hash"));
    assertEquals("no-store",result.getHeaders().getFirst("Cache-Control"));
    assertEquals(204,controller.manifest("android","v1","uuid","1",request).getStatusCode().value());
    verify(db,atLeastOnce()).list(contains("ORDER BY p.published_at DESC,p.id DESC LIMIT 1"),eq("v1"),eq("android"));
  }
  @Test void physicalFileAloneCannotBypassReviewOrWithdrawal() throws Exception {
    String hash="a".repeat(64);Path file=dir.resolve("mobile-update-assets/"+hash);Files.createDirectories(file.getParent());Files.writeString(file,"bundle");
    assertEquals(404,assertThrows(Failure.class,()->controller.asset(hash)).status);
    when(db.exists(anyString(),any(byte[].class))).thenReturn(true);
    assertEquals(200,controller.asset(hash).getStatusCode().value());
    verify(db,atLeastOnce()).exists(contains("p.status='PUBLISHED'"),any(byte[].class));
  }
  @Test void unsupportedVersionsAndUnsafePathsAreRejected() {
    assertEquals(406,assertThrows(Failure.class,()->controller.manifest("ios","v1",null,"0",request)).status);
    assertEquals(400,assertThrows(Failure.class,()->controller.manifest("ios","../private",null,"1",request)).status);
    assertEquals(400,assertThrows(Failure.class,()->controller.manifest("web","v1",null,"1",request)).status);
    assertEquals(404,assertThrows(Failure.class,()->controller.asset("../secret")).status);
  }
  @Test void sameRnVersionBuildReturns204EvenWhenEmbeddedAndPublishedIdsDiffer() {
    var sha="a".repeat(64);
    var content=Db.map("launchAsset",Db.map("sha256",sha,"key","bundle","fileExtension",".hbc","contentType","application/octet-stream"),"assets",List.of());
    when(db.parse("descriptor")).thenReturn(Db.map("content",content,"expoConfig",Map.of("name","剧光")));
    when(db.list(anyString(),eq("v1"),eq("ios"))).thenReturn(List.of(Db.map("update_id","uploaded-id","descriptor","descriptor","published_at",Timestamp.from(java.time.Instant.parse("2026-12-11T00:00:00Z")),"version_name","1.0.2","format_version",2)));
    when(request.getHeader("X-Juguang-RN-Version")).thenReturn("1.0.2");
    when(request.getHeader("X-Juguang-RN-Build")).thenReturn("2");
    assertEquals(204,controller.manifest("ios","v1","embedded-id","1",request).getStatusCode().value());
    verify(db,never()).parse(anyString());
    when(request.getHeader("X-Juguang-RN-Build")).thenReturn("1");
    assertEquals(200,controller.manifest("ios","v1","embedded-id","1",request).getStatusCode().value());
  }

}
