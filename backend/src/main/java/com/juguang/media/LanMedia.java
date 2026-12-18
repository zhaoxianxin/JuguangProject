package com.juguang.media;

import com.juguang.common.Failure;
import java.nio.file.*;
import java.util.concurrent.*;
import org.springframework.stereotype.Service;

/** A separate MP4 derivative for DLNA renderers; existing HLS outputs are untouched. */
@Service
public class LanMedia {
  private final Media media;
  private final ConcurrentHashMap<Long, Object> locks = new ConcurrentHashMap<>();

  public LanMedia(Media media) { this.media = media; }

  public Path mp4(long assetId) {
    synchronized (locks.computeIfAbsent(assetId, id -> new Object())) {
      Path target = media.path("processed/" + assetId + "/dlna-video.mp4");
      if (Files.isRegularFile(target)) return target;
      Path input = media.path("processed/" + assetId + "/index.m3u8");
      Failure.check(Files.isRegularFile(input), 404, "NOT_FOUND", "投屏视频尚未准备好");
      Path temp = null;
      try {
        temp = Files.createTempFile(target.getParent(), "dlna-", ".mp4");
        var process = new ProcessBuilder(System.getenv().getOrDefault("DRAMA_FFMPEG", "ffmpeg"),
            "-nostdin", "-y", "-protocol_whitelist", "file,crypto,data", "-i", input.toString(),
            "-c", "copy", "-movflags", "+faststart", temp.toString())
            .redirectError(ProcessBuilder.Redirect.DISCARD).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
        if (!process.waitFor(60, TimeUnit.SECONDS)) {
          process.destroyForcibly();
          throw new Failure(503, "MEDIA_PREPARING", "电视播放资源准备超时，请稍后重试");
        }
        Failure.check(process.exitValue() == 0 && Files.size(temp) > 0,
            503, "MEDIA_PREPARING", "电视播放资源准备失败，请稍后重试");
        Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE);
        return target;
      } catch (Failure error) { throw error; }
      catch (Exception error) {
        if (error instanceof InterruptedException) Thread.currentThread().interrupt();
        throw new Failure(503, "MEDIA_PREPARING", "电视播放资源暂不可用");
      } finally {
        if (temp != null) try { Files.deleteIfExists(temp); } catch (Exception ignored) {}
      }
    }
  }
}
