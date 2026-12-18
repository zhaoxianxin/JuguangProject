package com.juguang.admin;

import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.auth.Auth;
import com.juguang.catalog.Catalog;
import com.juguang.common.Db;
import com.juguang.common.AdminPage;
import com.juguang.media.Media;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.file.Files;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
public class HomePopupController {
  final Db db;
  final Auth auth;
  final Catalog catalog;
  final Media media;
  public HomePopupController(Db db, Auth auth, Catalog catalog, Media media) {
    this.db=db; this.auth=auth; this.catalog=catalog; this.media=media;
  }
  public record Popup(String title, long imageAssetId, Long dramaId, String status,
      String frequency, int sortOrder, Instant startsAt, Instant endsAt, long expectedVersion) {}
  public record Version(long expectedVersion) {}
  void validate(Popup x) {
    check(x.title()!=null && !x.title().isBlank() && x.title().length()<=100
      && x.status()!=null && List.of("DRAFT","PUBLISHED","OFFLINE").contains(x.status())
      && x.frequency()!=null && List.of("SESSION","DAILY","ONCE").contains(x.frequency())
      && x.startsAt()!=null && x.endsAt()!=null && x.endsAt().isAfter(x.startsAt()),
      400,"INVALID_ARGUMENT","请填写广告标题、有效时间、展示频次和状态");
    // Same material lock as media.delete: a campaign cannot reference an asset being deleted.
    var image=db.one("SELECT * FROM media_asset WHERE id=? AND deleted_at IS NULL AND status='READY' AND kind='AD_IMAGE' FOR UPDATE",x.imageAssetId());
    check(List.of("image/gif","image/png","image/jpeg").contains(image.get("mime_type")),400,"INVALID_IMAGE","请选择已就绪的广告图片素材");
    if(x.dramaId()!=null) {
      db.one("SELECT id FROM drama WHERE id=? AND deleted_at IS NULL",x.dramaId());
      if(x.status().equals("PUBLISHED")) catalog.detail(x.dramaId(),0);
    }
  }
  Map<String,Object> card(Map<String,Object> x) {
    return map("id",x.get("id").toString(),"title",x.get("title"),
      "imageAssetId",x.get("image_asset_id").toString(),"imageName",x.get("image_name"),
      "dramaId",x.get("drama_id")==null?null:x.get("drama_id").toString(),
      "status",x.get("status"),"frequency",x.get("frequency"),"sortOrder",x.get("sort_order"),
      "startsAt",((Timestamp)x.get("starts_at")).toInstant().toString(),
      "endsAt",((Timestamp)x.get("ends_at")).toInstant().toString(),"version",x.get("version"),
      "imageUrl","/api/v1/home-popup/"+x.get("id")+"/image?version="+x.get("version"));
  }
  @GetMapping("/admin/v1/home-popups")
  @Transactional(readOnly=true)
  Object list(@ModelAttribute AdminPage.Query paging,HttpServletRequest q) {
    auth.admin(q,"campaign:write");
    return ok(AdminPage.query(db,paging,"SELECT p.*,m.name image_name FROM home_popup p JOIN media_asset m ON m.id=p.image_asset_id ORDER BY p.sort_order,p.id DESC","SELECT COUNT(*) n FROM home_popup p JOIN media_asset m ON m.id=p.image_asset_id",0,rows->rows.stream().map(this::card).toList()));
  }
  @PostMapping("/admin/v1/home-popups")
  @Transactional
  Object create(@RequestBody Popup x,HttpServletRequest q) {
    long actor=auth.admin(q,"campaign:write");validate(x);
    long id=db.id("INSERT INTO home_popup(title,image_asset_id,drama_id,status,frequency,sort_order,starts_at,ends_at,created_by) VALUES(?,?,?,?,?,?,?,?,?)",
      x.title().strip(),x.imageAssetId(),x.dramaId(),x.status(),x.frequency(),x.sortOrder(),Timestamp.from(x.startsAt()),Timestamp.from(x.endsAt()),actor);
    catalog.audit(actor,"popup.create","home_popup",id,map("status",x.status()));
    return ok(map("id",""+id));
  }
  @PatchMapping("/admin/v1/home-popups/{id}")
  @Transactional
  Object edit(@PathVariable long id,@RequestBody Popup x,HttpServletRequest q) {
    long actor=auth.admin(q,"campaign:write");
    var row=db.one("SELECT * FROM home_popup WHERE id=? FOR UPDATE",id);
    check(db.number(row,"version")==x.expectedVersion(),409,"REVISION_CONFLICT","广告已更新，请刷新后重试");
    validate(x);
    db.update("UPDATE home_popup SET title=?,image_asset_id=?,drama_id=?,status=?,frequency=?,sort_order=?,starts_at=?,ends_at=?,version=version+1 WHERE id=?",
      x.title().strip(),x.imageAssetId(),x.dramaId(),x.status(),x.frequency(),x.sortOrder(),Timestamp.from(x.startsAt()),Timestamp.from(x.endsAt()),id);
    catalog.audit(actor,"popup.change","home_popup",id,map("status",x.status()));
    return ok(map("id",""+id));
  }
  @DeleteMapping("/admin/v1/home-popups/{id}")
  @Transactional
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable long id,@RequestBody Version x,HttpServletRequest q) {
    long actor=auth.admin(q,"campaign:write");
    check(db.update("DELETE FROM home_popup WHERE id=? AND version=?",id,x.expectedVersion())==1,409,"REVISION_CONFLICT","广告已更新或删除，请刷新后重试");
    catalog.audit(actor,"popup.delete","home_popup",id,map());
  }
  static final String LIVE="SELECT p.*,m.name image_name,m.storage_key,m.mime_type FROM home_popup p JOIN media_asset m ON m.id=p.image_asset_id WHERE p.status='PUBLISHED' AND p.starts_at<=UTC_TIMESTAMP(3) AND p.ends_at>UTC_TIMESTAMP(3) AND m.deleted_at IS NULL AND m.status='READY' AND (p.drama_id IS NULL OR EXISTS (SELECT d.id FROM drama d JOIN content_revision r ON r.id=d.live_revision_id WHERE d.id=p.drama_id AND "+Catalog.VISIBLE+"))";
  @GetMapping("/api/v1/home-popup")
  ResponseEntity<?> current() {
    var rows=db.list(LIVE+" ORDER BY p.sort_order,p.id DESC LIMIT 1");
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ok(rows.isEmpty()?null:card(rows.getFirst())));
  }
  @GetMapping("/api/v1/home-popup/{id}/image")
  ResponseEntity<?> image(@PathVariable long id) {
    var row=db.one(LIVE+" AND p.id=?",id);
    var path=media.path(row.get("storage_key").toString());
    check(Files.isRegularFile(path),404,"NOT_FOUND","广告素材不存在");
    return ResponseEntity.ok().cacheControl(CacheControl.noStore())
      .header("X-Content-Type-Options","nosniff").contentType(MediaType.parseMediaType(row.get("mime_type").toString()))
      .body(new FileSystemResource(path));
  }
}
