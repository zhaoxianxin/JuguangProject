package com.juguang.media;

import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.auth.*;
import com.juguang.commerce.Commerce;
import com.juguang.common.*;
import com.juguang.library.Library;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.sql.Timestamp;
import java.util.*;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** Independent DLNA grants. Browser pairing uses its existing controller and cookies. */
@RestController
public class LanCastController {
  final Db db;
  final Auth auth;
  final Crypto crypto;
  final Media media;
  final LanMedia files;
  final Library library;
  final Commerce commerce;
  static final String ACTIVE = """
      SELECT c.*,p.episode_id,p.drama_id,p.history_epoch,p.last_seq,p.last_position_ms,
      p.history_excluded,p.delivery_version,u.history_epoch user_history_epoch,
      e.episode_no,e.duration_ms,e.media_asset_id,r.title
      FROM lan_cast c JOIN app_session a ON a.id=c.login_id AND a.user_id=c.user_id
      AND a.revoked_at IS NULL AND a.expires_at>UTC_TIMESTAMP(3)
      JOIN app_user u ON u.id=c.user_id AND u.status='ACTIVE'
      JOIN play_session p ON p.id=c.session_id AND p.user_id=c.user_id
      AND p.revoked_at IS NULL AND p.expires_at>UTC_TIMESTAMP(3)
      JOIN episode e ON e.id=p.episode_id JOIN content_revision r ON r.id=e.revision_id
      WHERE c.expires_at>UTC_TIMESTAMP(3) AND
      """;

  public LanCastController(Db db, Auth auth, Crypto crypto, Media media, LanMedia files,
      Library library, Commerce commerce) {
    this.db=db; this.auth=auth; this.crypto=crypto; this.media=media; this.files=files;
    this.library=library; this.commerce=commerce;
  }

  Map<String,Object> validate(Map<String,Object> row) {
    check(commerce.member(db.number(row,"user_id")),403,"VIP_REQUIRED","附近电视投屏仅限有效会员使用");
    var episode=media.playable(db.number(row,"episode_id"));
    check(db.number(episode,"delivery_version")==db.number(row,"delivery_version"),
        410,"CONTENT_CHANGED","内容已更新，请重新连接电视");
    commerce.requireWatch(db.number(row,"user_id"),episode);
    return row;
  }

  Map<String,Object> owner(long id,HttpServletRequest request,boolean lock) {
    long uid=auth.user(request,true);
    if(lock) db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE",uid);
    return validate(db.one(ACTIVE+" c.id=? AND c.user_id=? AND c.login_id=?",
        id,uid,auth.appLoginId(request)));
  }

  String proof(Map<String,Object> row) {
    return "lan:"+row.get("id")+":"+row.get("login_id")+":"
        +((Timestamp)row.get("expires_at")).toInstant().toEpochMilli();
  }

  String origin() {
    String origin=System.getenv().getOrDefault("DRAMA_LAN_MEDIA_ORIGIN",
        System.getenv().getOrDefault("DRAMA_PUBLIC_URL","http://127.0.0.1:8080")).replaceAll("/+$","");
    URI uri=URI.create(origin);
    check(uri.getHost()!=null && Set.of("http","https").contains(uri.getScheme())
        && !Set.of("localhost","127.0.0.1","0.0.0.0","::1").contains(uri.getHost()),
        503,"LAN_MEDIA_UNREACHABLE","本地媒体服务尚未提供电视可访问的地址，请重启开发服务后重试");
    return origin;
  }

  Object state(Map<String,Object> row) {
    return ok(map("id",row.get("id").toString(),"episodeId",row.get("episode_id").toString(),
        "episodeNo",row.get("episode_no"),"title",row.get("title"),"durationMs",row.get("duration_ms"),
        "positionMs",row.get("last_position_ms"),"autoNext",Commerce.flag(row.get("auto_next")),
        "ended",row.get("end_reason")!=null,"endReason",row.get("end_reason"),
        "mediaUrl",origin()+"/lan-media/"+row.get("id")+"/"+crypto.sign(proof(row))+"/"
            +row.get("episode_id")+"/video.mp4"));
  }

  long session(long episode,long uid) {
    @SuppressWarnings("unchecked") var value=(Map<String,Object>)media.play(episode,uid,"dlna");
    return Long.parseLong(value.get("playSessionId").toString());
  }

  public record Start(long positionMs,Boolean autoNext) {}
  @PostMapping("/api/v1/play-sessions/{sid}/lan-cast")
  @Transactional
  Object start(@PathVariable long sid,@RequestBody Start input,HttpServletRequest request) {
    origin();
    long uid=auth.user(request,true);
    db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE",uid);
    check(commerce.member(uid),403,"VIP_REQUIRED","附近电视投屏仅限有效会员使用");
    var current=media.authorizeSession(sid,uid,null);
    var episode=media.playable(db.number(current,"episode_id"));
    check(db.number(current,"delivery_version")==db.number(episode,"delivery_version"),410,"CONTENT_CHANGED","内容已更新");
    check(input.positionMs>=0 && input.positionMs<db.number(episode,"duration_ms"),400,"INVALID_ARGUMENT","投屏进度无效");
    auth.rate("lan-cast:"+uid,60,8);
    files.mp4(db.number(episode,"media_asset_id"));
    long playback=session(db.number(current,"episode_id"),uid);
    db.update("UPDATE play_session SET task_position_ms=? WHERE id=?",input.positionMs,playback);
    db.update("DELETE FROM lan_cast WHERE user_id=?",uid);
    long id=db.id("INSERT INTO lan_cast(user_id,login_id,session_id,auto_next,expires_at)"
        +" VALUES(?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 2 HOUR))",
        uid,auth.appLoginId(request),playback,!Boolean.FALSE.equals(input.autoNext));
    var row=owner(id,request,false);
    progress(row,input.positionMs);
    return state(owner(id,request,false));
  }

  void progress(Map<String,Object> row,long position) {
    check(position>=0 && position<=db.number(row,"duration_ms"),400,"INVALID_ARGUMENT","电视进度无效");
    if(!Commerce.flag(row.get("history_excluded")) && db.number(row,"history_epoch")==db.number(row,"user_history_epoch"))
      library.progress(db.number(row,"user_id"),db.number(row,"session_id"),db.number(row,"history_epoch"),
          db.number(row,"last_seq")+1,position);
  }

  @GetMapping("/api/v1/lan-casts/{id}")
  Object status(@PathVariable long id,HttpServletRequest request) { return state(owner(id,request,false)); }

  public record Position(long episodeId,long positionMs) {}
  @PostMapping("/api/v1/lan-casts/{id}/pulse")
  @Transactional
  Object pulse(@PathVariable long id,@RequestBody Position input,HttpServletRequest request) {
    var row=owner(id,request,true);
    if(input.episodeId==db.number(row,"episode_id")) progress(row,input.positionMs);
    return state(owner(id,request,false));
  }

  public record Next(long episodeId) {}
  @PostMapping("/api/v1/lan-casts/{id}/next")
  @Transactional
  Object next(@PathVariable long id,@RequestBody Next input,HttpServletRequest request) {
    var row=owner(id,request,true);
    if(input.episodeId!=db.number(row,"episode_id") || row.get("end_reason")!=null) return state(row);
    progress(row,db.number(row,"duration_ms"));
    String reason="DISABLED";
    if(Commerce.flag(row.get("auto_next"))) {
      var candidates=db.list("SELECT id FROM episode WHERE revision_id=(SELECT revision_id FROM episode WHERE id=?)"
          +" AND episode_no>? ORDER BY episode_no LIMIT 1",row.get("episode_id"),row.get("episode_no"));
      reason="SERIES_END";
      if(!candidates.isEmpty()) {
        Map<String,Object> episode=null;
        try { episode=media.playable(db.number(candidates.getFirst(),"id")); }
        catch(Failure error) { if(error.status!=404) throw error; }
        reason="UNAVAILABLE";
        if(episode!=null) {
          @SuppressWarnings("unchecked") var access=(Map<String,Object>)commerce.access(db.number(row,"user_id"),episode);
          reason="LOCKED";
          if(Commerce.flag(access.get("canWatch"))) {
            files.mp4(db.number(episode,"media_asset_id"));
            db.update("UPDATE lan_cast SET session_id=? WHERE id=?",session(db.number(episode,"id"),db.number(row,"user_id")),id);
            return state(owner(id,request,false));
          }
        }
      }
    }
    db.update("UPDATE lan_cast SET end_reason=? WHERE id=?",reason,id);
    return state(owner(id,request,false));
  }

  @DeleteMapping("/api/v1/lan-casts/{id}")
  Object stop(@PathVariable long id,HttpServletRequest request) {
    db.update("DELETE FROM lan_cast WHERE id=? AND user_id=? AND login_id=?",
        id,auth.user(request,true),auth.appLoginId(request));
    return ok(map("stopped",true));
  }

  @PostMapping("/api/v1/lan-casts/{id}/replay")
  @Transactional
  Object replay(@PathVariable long id,HttpServletRequest request) {
    var row=owner(id,request,true);
    db.update("UPDATE lan_cast SET end_reason=NULL WHERE id=?",id);
    progress(row,0);
    return state(owner(id,request,false));
  }

  @GetMapping("/lan-media/{id}/{signature}/{episodeId}/video.mp4")
  ResponseEntity<?> stream(@PathVariable long id,@PathVariable String signature,@PathVariable long episodeId) {
    var row=validate(db.one(ACTIVE+" c.id=?",id));
    check(crypto.matches(proof(row),signature),403,"MEDIA_TOKEN_INVALID","电视播放授权无效");
    check(episodeId==db.number(row,"episode_id"),410,"EPISODE_CHANGED","电视已切换剧集");
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.valueOf("video/mp4"))
        .header("transferMode.dlna.org","Streaming").header("contentFeatures.dlna.org","DLNA.ORG_OP=01;DLNA.ORG_CI=0")
        .body(new FileSystemResource(files.mp4(db.number(row,"media_asset_id"))));
  }

  @Scheduled(fixedDelay=300000)
  void cleanup() { db.update("DELETE FROM lan_cast WHERE expires_at<=UTC_TIMESTAMP(3)"); }
}
