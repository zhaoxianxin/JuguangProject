package com.juguang.media;

import com.juguang.common.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.regex.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
public class TranscodeWorker {
  final Db db;
  final Media media;
  final TransactionTemplate tx;
  final String owner = UUID.randomUUID().toString();

  public TranscodeWorker(
      Db d, Media m, org.springframework.transaction.PlatformTransactionManager pm) {
    db = d;
    media = m;
    tx = new TransactionTemplate(pm);
  }

  @Scheduled(fixedDelay = 2000)
  public void poll() {
    Map<String, Object> task =
        tx.execute(
            s -> {
              db.update(
                  "UPDATE media_task SET"
                      + " status=IF(attempt>=max_attempts,'DEAD','RETRY_WAIT'),next_run_at=UTC_TIMESTAMP(3)"
                      + " WHERE status='RUNNING' AND lease_until<UTC_TIMESTAMP(3)");
              var rows =
                  db.list(
                      "SELECT * FROM media_task WHERE status IN ('PENDING','RETRY_WAIT') AND"
                          + " next_run_at<=UTC_TIMESTAMP(3) AND attempt<max_attempts ORDER BY id"
                          + " LIMIT 1 FOR UPDATE SKIP LOCKED");
              if (rows.isEmpty()) return null;
              var t = rows.getFirst();
              db.update(
                  "UPDATE media_task SET"
                      + " status='RUNNING',attempt=attempt+1,lock_owner=?,lease_version=lease_version+1,lease_until=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL"
                      + " 15 MINUTE) WHERE id=?",
                  owner,
                  t.get("id"));
              return db.one("SELECT * FROM media_task WHERE id=?", t.get("id"));
            });
    if (task == null) return;
    long aid = db.number(task, "asset_id");
    Path temp = media.path("processing/" + aid + "-" + task.get("lease_version"));
    try {
      var a = db.one("SELECT * FROM media_asset WHERE id=?", aid);
      Files.createDirectories(temp);
      db.update("UPDATE media_asset SET status='PROCESSING' WHERE id=?", aid);
      String ff = System.getenv().getOrDefault("DRAMA_FFMPEG", "ffmpeg");
      Path log = temp.resolve("ffmpeg.log");
      var cmd =
          List.of(
              ff,
              "-nostdin",
              "-y",
              "-protocol_whitelist",
              "file,pipe",
              "-i",
              media.path(a.get("storage_key").toString()).toString(),
              "-map",
              "0:v:0",
              "-map",
              "0:a:0?",
              "-vf",
              "scale=w='min(720,iw)':h=-2",
              "-c:v",
              "libx264",
              "-preset",
              "veryfast",
              "-crf",
              "24",
              "-c:a",
              "aac",
              "-b:a",
              "96k",
              "-force_key_frames",
              "expr:gte(t,n_forced*4)",
              "-t",
              "1200",
              "-f",
              "hls",
              "-hls_time",
              "4",
              "-hls_playlist_type",
              "vod",
              "-hls_segment_filename",
              temp.resolve("seg%04d.ts").toString(),
              temp.resolve("index.m3u8").toString());
      var process =
          new ProcessBuilder(cmd).redirectErrorStream(true).redirectOutput(log.toFile()).start();
      boolean done = process.waitFor(600, TimeUnit.SECONDS);
      if (!done) {
        process.destroyForcibly();
        throw new IllegalStateException("转码超时");
      }
      if (process.exitValue() != 0) throw new IllegalStateException("视频格式或解码失败，请检查源文件");
      String output = Files.readString(log);
      Matcher duration = Pattern.compile("Duration: (\\d+):(\\d+):(\\d+\\.\\d+)").matcher(output);
      if (!duration.find()) throw new IllegalStateException("无法确认视频时长");
      double seconds =
          Integer.parseInt(duration.group(1)) * 3600
              + Integer.parseInt(duration.group(2)) * 60
              + Double.parseDouble(duration.group(3));
      if (seconds <= 0 || seconds > 1200) throw new IllegalStateException("视频时长必须在 20 分钟以内");
      long ms = (long) (seconds * 1000);
      tx.executeWithoutResult(
          s -> {
            var current = db.one("SELECT * FROM media_task WHERE id=? FOR UPDATE", task.get("id"));
            if (!owner.equals(current.get("lock_owner"))
                || !task.get("lease_version").equals(current.get("lease_version"))) return;
            Path target = media.path("processed/" + aid);
            try {
              Files.createDirectories(target.getParent());
              if (Files.exists(target)) throw new IllegalStateException("输出目录已存在");
              Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE);
            } catch (Exception e) {
              throw new IllegalStateException(e);
            }
            db.update(
                "UPDATE media_asset SET status='READY',duration_ms=?,outputs=? WHERE id=?",
                ms,
                db.json(Map.of("hls", "processed/" + aid + "/index.m3u8")),
                aid);
            db.update(
                "UPDATE media_task SET status='SUCCEEDED',lease_until=NULL WHERE id=?",
                task.get("id"));
          });
    } catch (Exception e) {
      int changed =
          db.update(
              "UPDATE media_task SET"
                  + " status=IF(attempt>=max_attempts,'DEAD','RETRY_WAIT'),next_run_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL"
                  + " 1 MINUTE),last_error_code='TRANSCODE_FAILED',last_error_message=?,lease_until=NULL"
                  + " WHERE id=? AND lock_owner=? AND lease_version=?",
              e.getMessage() == null
                  ? "转码失败"
                  : e.getMessage().substring(0, Math.min(450, e.getMessage().length())),
              task.get("id"),
              owner,
              task.get("lease_version"));
      if (changed == 1)
        db.update("UPDATE media_asset SET status='FAILED' WHERE id=? AND status='PROCESSING'", aid);
    }
  }
}
