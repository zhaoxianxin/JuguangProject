package com.juguang.admin;

import com.juguang.common.Db;
import com.juguang.common.Failure;
import com.juguang.media.Media;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.file.*;
import java.sql.Timestamp;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

/** Expo Updates v1: only reviewed, published packages may be distributed. */
@RestController
public class MobileUpdateController {
  final Media media;final Db db;final String publicOrigin;
  public MobileUpdateController(Media media,Db db,@Value("${DRAMA_UPDATES_PUBLIC_URL:}") String origin){this.media=media;this.db=db;this.publicOrigin=origin.replaceAll("/+$","");}
  static HttpHeaders headers(){
    var h=new HttpHeaders();h.set("expo-protocol-version","1");h.set("expo-sfv-version","0");
    h.set("expo-manifest-filters","");h.set("expo-server-defined-headers","");
    h.set("Cache-Control","no-store");h.set("Vary","expo-platform, expo-runtime-version, expo-current-update-id, X-Juguang-RN-Version, X-Juguang-RN-Build");return h;
  }
  Map<String,Object> assetDescriptor(Object raw,String origin){
    var x=PackageArchive.object(raw);String sha=x.get("sha256").toString();
    return Db.map("key",x.get("key"),"hash",Base64.getUrlEncoder().withoutPadding().encodeToString(HexFormat.of().parseHex(sha)),
      "fileExtension",x.get("fileExtension"),"contentType",x.get("contentType"),"url",origin+"/api/v1/mobile-update-assets/"+sha);
  }
  @GetMapping("/api/v1/mobile-updates")
  ResponseEntity<?> manifest(
      @RequestHeader(value="expo-platform",required=false) String platform,
      @RequestHeader(value="expo-runtime-version",required=false) String runtime,
      @RequestHeader(value="expo-current-update-id",required=false) String current,
      @RequestHeader(value="expo-protocol-version",defaultValue="1") String protocol,HttpServletRequest q) {
    Failure.check(protocol.equals("1"),406,"UNSUPPORTED_PROTOCOL","仅支持 Expo Updates v1");
    Failure.check(("ios".equals(platform)||"android".equals(platform)) && runtime!=null && runtime.matches("[A-Za-z0-9._-]{1,100}"),
      400,"INVALID_ARGUMENT","请提供有效的平台与原生运行时版本");
    var rows=db.list("SELECT v.update_id,v.descriptor,p.published_at,p.version_name,p.format_version FROM app_package p JOIN app_package_platform v ON v.package_id=p.id WHERE p.status='PUBLISHED' AND p.deleted_at IS NULL AND p.runtime_version=? AND v.platform=? ORDER BY p.published_at DESC,p.id DESC LIMIT 1",runtime,platform);
    var h=headers();if(rows.isEmpty())return new ResponseEntity<>(null,h,HttpStatus.NO_CONTENT);
    var row=rows.getFirst();if(row.get("update_id").equals(current))return new ResponseEntity<>(null,h,HttpStatus.NO_CONTENT);
    String runningName=q.getHeader("X-Juguang-RN-Version"),runningBuild=q.getHeader("X-Juguang-RN-Build");
    if(runningName!=null && runningBuild!=null && runningName.equals(row.get("version_name")) && runningBuild.equals(String.valueOf(row.get("format_version"))))
      return new ResponseEntity<>(null,h,HttpStatus.NO_CONTENT);
    var descriptor=PackageArchive.object(db.parse(row.get("descriptor")));var content=PackageArchive.object(descriptor.get("content"));
    String origin=publicOrigin.isBlank()?q.getRequestURL().toString().replaceFirst("/api/v1/mobile-updates$",""):publicOrigin;
    var manifest=Db.map("id",row.get("update_id"),"createdAt",((Timestamp)row.get("published_at")).toInstant().toString(),"runtimeVersion",runtime,
      "launchAsset",assetDescriptor(content.get("launchAsset"),origin),"assets",((List<?>)content.get("assets")).stream().map(x->assetDescriptor(x,origin)).toList(),
      "metadata",Db.map("versionName",row.get("version_name"),"formatVersion",row.get("format_version")),"extra",Db.map("expoClient",descriptor.get("expoConfig")));
    h.setContentType(MediaType.parseMediaType("application/expo+json"));return new ResponseEntity<>(db.json(manifest),h,HttpStatus.OK);
  }
  @GetMapping("/api/v1/mobile-update-assets/{hash}")
  ResponseEntity<?> asset(@PathVariable String hash){
    Failure.check(hash.matches("[a-f0-9]{64}") && db.exists("SELECT a.package_id FROM app_package_asset a JOIN app_package p ON p.id=a.package_id WHERE a.sha256=? AND p.status='PUBLISHED' AND p.deleted_at IS NULL LIMIT 1",HexFormat.of().parseHex(hash)),404,"NOT_FOUND","更新资源未上架或不存在");
    Path file=media.path("mobile-update-assets/"+hash);Failure.check(Files.isRegularFile(file),404,"NOT_FOUND","更新资源不存在");
    return ResponseEntity.ok().header("Cache-Control","no-store").header("X-Content-Type-Options","nosniff")
      .contentType(MediaType.APPLICATION_OCTET_STREAM).body(new FileSystemResource(file));
  }
}
