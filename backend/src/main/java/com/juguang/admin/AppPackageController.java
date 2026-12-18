package com.juguang.admin;

import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;
import com.juguang.auth.Auth;
import com.juguang.common.*;
import com.juguang.media.Media;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.HexFormat;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/admin/v1/app-packages")
public class AppPackageController {
  final Auth auth;final AppPackages packages;final Media media;final Db db;final Idempotency idem;
  public AppPackageController(Auth a,AppPackages p,Media m,Db d,Idempotency i){auth=a;packages=p;media=m;db=d;idem=i;}
  @GetMapping
  Object list(@RequestParam(required=false) String status,@ModelAttribute AdminPage.Query paging,HttpServletRequest q){auth.admin(q,"app-package:read");return ok(packages.list(status,paging));}
  @GetMapping("/{id}")
  Object detail(@PathVariable long id,HttpServletRequest q){auth.admin(q,"app-package:read");return ok(packages.detail(id));}
  @PostMapping(consumes="application/zip")
  Object upload(@RequestHeader("X-Package-SHA256") String sha,@RequestHeader("Idempotency-Key") String key,HttpServletRequest q) throws Exception {
    long actor=auth.admin(q,"app-package:write");
    check(sha.matches("[a-f0-9]{64}"),400,"INVALID_ARGUMENT","请提供有效的更新包 SHA-256");
    check(key!=null && !key.isBlank() && key.length()<=96,400,"IDEMPOTENCY_KEY_REQUIRED","请求缺少幂等键");
    check(q.getContentLengthLong()<=PackageArchive.MAX_ARCHIVE,413,"PAYLOAD_TOO_LARGE","更新包不可超过 100 MiB");
    Path dir=media.path("app-package-incoming");Files.createDirectories(dir);Path temp=Files.createTempFile(dir,"upload-",".zip");
    try {
      var digest=MessageDigest.getInstance("SHA-256");long bytes=0;
      try(var in=q.getInputStream();var out=Files.newOutputStream(temp)){
        byte[] buffer=new byte[65536];int read;
        while((read=in.read(buffer))!=-1){bytes+=read;check(bytes<=PackageArchive.MAX_ARCHIVE,413,"PAYLOAD_TOO_LARGE","更新包不可超过 100 MiB");digest.update(buffer,0,read);out.write(buffer,0,read);}
      }
      check(HexFormat.of().formatHex(digest.digest()).equals(sha),422,"CHECKSUM_MISMATCH","上传包校验失败，请重新上传");
      final long size=bytes;
      return ok(idem.run("admin:"+actor,"app-packages.upload",key,map("sha256",sha),()->{
        try{return packages.upload(actor,temp,sha,size);}
        catch(Failure e){throw e;}catch(Exception e){throw new Failure(503,"STORAGE_UNAVAILABLE","更新包存储暂不可用");}
      }));
    } finally {Files.deleteIfExists(temp);}
  }
  public record Edit(long expectedVersion,String versionName,String notes){}
  public record Change(long expectedVersion,String note){}
  @PatchMapping("/{id}")
  Object edit(@PathVariable long id,@RequestBody Edit r,HttpServletRequest q){long actor=auth.admin(q,"app-package:write");packages.edit(id,r.expectedVersion(),r.versionName(),r.notes(),actor);return ok(map("id",""+id));}
  @DeleteMapping("/{id}")
  Object delete(@PathVariable long id,@RequestBody Change r,HttpServletRequest q){long actor=auth.admin(q,"app-package:write");packages.delete(id,r.expectedVersion(),actor);return ok(map("id",""+id));}
  @PostMapping("/{id}/submit")
  Object submit(@PathVariable long id,@RequestBody Change r,HttpServletRequest q){long actor=auth.admin(q,"app-package:write");packages.submit(id,r.expectedVersion(),actor);return ok(map("id",""+id));}
  @PostMapping("/{id}/approve")
  Object approve(@PathVariable long id,@RequestBody Change r,HttpServletRequest q){long actor=auth.admin(q,"app-package:review");packages.review(id,r.expectedVersion(),true,r.note()==null?"":r.note(),actor);return ok(map("id",""+id));}
  @PostMapping("/{id}/reject")
  Object reject(@PathVariable long id,@RequestBody Change r,HttpServletRequest q){long actor=auth.admin(q,"app-package:review");packages.review(id,r.expectedVersion(),false,r.note(),actor);return ok(map("id",""+id));}
  @PostMapping("/{id}/offline")
  Object offline(@PathVariable long id,@RequestBody Change r,HttpServletRequest q){long actor=auth.admin(q,"app-package:offline");packages.offline(id,r.expectedVersion(),r.note(),actor);return ok(map("id",""+id));}
  @GetMapping("/{id}/archive")
  ResponseEntity<?> archive(@PathVariable long id,HttpServletRequest q){
    auth.admin(q,"app-package:read");var row=db.one("SELECT archive_key,archive_bytes FROM app_package WHERE id=? AND deleted_at IS NULL",id);
    Path file=media.path(row.get("archive_key").toString());check(Files.isRegularFile(file),404,"NOT_FOUND","原始更新包不存在");
    return ResponseEntity.ok().header("Cache-Control","no-store").header("X-Content-Type-Options","nosniff")
      .header("Content-Disposition","attachment; filename=app-package-"+id+".zip").contentLength(db.number(row,"archive_bytes"))
      .contentType(MediaType.parseMediaType("application/zip")).body(new FileSystemResource(file));
  }
}
