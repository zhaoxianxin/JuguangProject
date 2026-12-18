package com.juguang.admin;
import static org.junit.jupiter.api.Assertions.*;
import com.juguang.common.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.ObjectMapper;
class PackageArchiveTest {
  @TempDir Path dir;
  Db db=new Db(null,new ObjectMapper());
  byte[] payload="test Hermes bytecode".getBytes();
  String sha() throws Exception{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(payload));}
  Map<String,Object> metadata() throws Exception {
    var launch=Db.map("sha256",sha(),"key",HexFormat.of().formatHex(MessageDigest.getInstance("MD5").digest(payload)),"fileExtension",".bundle","contentType","application/javascript");
    return Db.map("formatVersion",1,"versionName","1.0+test","runtimeVersion","test-runtime","notes","测试","platforms",Map.of("ios",Db.map("launchAsset",launch,"assets",List.of())),"expoConfig",Map.of("name","剧光"));
  }
  Path archive(Map<String,Object> metadata,Map<String,byte[]> files) throws Exception {
    Path path=dir.resolve(UUID.randomUUID()+".zip");
    try(var zip=new ZipOutputStream(Files.newOutputStream(path))){
      zip.putNextEntry(new ZipEntry("package.json"));zip.write(db.json(metadata).getBytes(java.nio.charset.StandardCharsets.UTF_8));zip.closeEntry();
      for(var x:files.entrySet()){zip.putNextEntry(new ZipEntry(x.getKey()));zip.write(x.getValue());zip.closeEntry();}
    }return path;
  }
  @Test void checksBothDigestsAndWritesOnlyContentAddressedFiles() throws Exception {
    var result=PackageArchive.read(archive(metadata(),Map.of("files/"+sha(),payload)),dir.resolve("assets"),db);
    assertEquals("test-runtime",result.runtime());assertEquals(payload.length,result.unpackedBytes());
    assertArrayEquals(payload,Files.readAllBytes(dir.resolve("assets/"+sha())));
  }
  @Test void refusesTraversalAndUnreferencedFiles() throws Exception {
    assertEquals("INVALID_APP_PACKAGE",assertThrows(Failure.class,()->PackageArchive.read(archive(metadata(),Map.of("../outside",payload)),dir.resolve("assets"),db)).code);
    assertThrows(Failure.class,()->PackageArchive.read(archive(metadata(),Map.of("files/"+sha(),payload,"files/"+"a".repeat(64),payload)),dir.resolve("assets"),db));
    assertFalse(Files.exists(dir.resolve("outside")));
  }
  @Test void refusesMissingTamperedAndDuplicateLogicalAssets() throws Exception {
    assertThrows(Failure.class,()->PackageArchive.read(archive(metadata(),Map.of()),dir.resolve("assets"),db));
    assertEquals("CHECKSUM_MISMATCH",assertThrows(Failure.class,()->PackageArchive.read(archive(metadata(),Map.of("files/"+sha(),"tampered".getBytes())),dir.resolve("assets"),db)).code);
    var metadata=metadata();var platform=PackageArchive.object(PackageArchive.object(metadata.get("platforms")).get("ios"));
    platform.put("assets",List.of(platform.get("launchAsset")));
    assertThrows(Failure.class,()->PackageArchive.read(archive(metadata,Map.of("files/"+sha(),payload)),dir.resolve("assets"),db));
  }
  Map<String,Object> release(int build) throws Exception {
    var x=metadata();x.put("schemaVersion",1);x.put("formatVersion",build);x.put("versionName","1.0.1");
    x.put("expoConfig",Db.map("version","1.0.1","ios",Db.map("buildNumber",""+build),"android",Db.map("versionCode",build)));
    return x;
  }
  @Test void buildNumberIsIndependentFromArchiveSchemaAndLegacyRemainsReadable() throws Exception {
    var parsed=PackageArchive.read(archive(release(7),Map.of("files/"+sha(),payload)),dir.resolve("new-assets"),db);
    assertEquals(7,parsed.formatVersion());assertEquals(1,parsed.schemaVersion());assertEquals("1.0.1",parsed.name());
    var legacy=PackageArchive.read(archive(metadata(),Map.of("files/"+sha(),payload)),dir.resolve("old-assets"),db);
    assertEquals(1,legacy.formatVersion());assertEquals(0,legacy.schemaVersion());
  }
  @Test void rejectsInvalidOrInconsistentNativeVersions() throws Exception {
    for(Object build:List.of(0,-1,1.5,"2",2100000001L)) {
      var x=release(2);x.put("formatVersion",build);
      assertThrows(Failure.class,()->PackageArchive.read(archive(x,Map.of("files/"+sha(),payload)),dir.resolve("invalid"),db));
    }
    var mismatch=release(7);PackageArchive.object(PackageArchive.object(mismatch.get("expoConfig")).get("ios")).put("buildNumber","8");
    assertEquals("PACKAGE_VERSION_MISMATCH",assertThrows(Failure.class,()->PackageArchive.read(archive(mismatch,Map.of("files/"+sha(),payload)),dir.resolve("mismatch"),db)).code);
    var schema=release(7);schema.put("schemaVersion",2);
    assertThrows(Failure.class,()->PackageArchive.read(archive(schema,Map.of("files/"+sha(),payload)),dir.resolve("schema"),db));
  }
  @Test void refusesCompressedOversizeEntriesBeforeExtracting() throws Exception {
    Path path=dir.resolve("large.zip");
    try(var zip=new ZipOutputStream(Files.newOutputStream(path))){zip.putNextEntry(new ZipEntry("files/"+"a".repeat(64)));byte[] zeros=new byte[1024*1024];for(int i=0;i<65;i++)zip.write(zeros);zip.closeEntry();}
    assertTrue(Files.size(path)<100000);
    assertThrows(Failure.class,()->PackageArchive.read(path,dir.resolve("assets"),db));assertFalse(Files.exists(dir.resolve("assets")));
  }
}
