package com.juguang.commerce;

import com.juguang.catalog.Catalog;
import com.juguang.common.Db;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.util.HtmlUtils;

@RestController
public class InvitePage {
  private final Db db;

  public InvitePage(Db db) {
    this.db = db;
  }

  @GetMapping(value = "/s/{code}", produces = MediaType.TEXT_HTML_VALUE)
  ResponseEntity<String> page(
      @PathVariable String code, @RequestParam(required = false) Long dramaId) {
    if (!code.matches("[A-HJ-NP-Z2-9]{8}")
        || !db.exists(
            "SELECT p.user_id FROM invite_profile p JOIN app_user u ON u.id=p.user_id WHERE"
                + " p.invite_code=? AND u.status='ACTIVE'",
            code)) return ResponseEntity.notFound().build();
    String title = "来剧光，一起追好剧";
    String link = "juguang:///invite?code=" + code;
    if (dramaId != null) {
      var data =
          db.list(
              "SELECT r.title FROM drama d JOIN content_revision r ON r.id=d.live_revision_id WHERE"
                  + " d.id=? AND "
                  + Catalog.VISIBLE,
              dramaId);
      if (!data.isEmpty()) {
        title = "一起看《" + HtmlUtils.htmlEscape(data.getFirst().get("title").toString()) + "》";
        link += "&amp;dramaId=" + dramaId;
      }
    }
    String html =
        """
        <!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <meta name="referrer" content="no-referrer"><title>剧光 · 好友邀请</title>
        <style>
          *{box-sizing:border-box}body{margin:0;padding:24px;background:radial-gradient(ellipse at top,#35244b,#101115 70%%);color:#f6f2ff;
          font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100svh}
          main{max-width:420px;width:100%%;text-align:center}small{letter-spacing:4px;color:#dcc6ff}
          h1{font-size:29px;overflow-wrap:anywhere}p{line-height:1.7;color:#c1bacf;font-size:14px}
          section{margin:30px 0;background:#231e31;border:1px solid #46395d;border-radius:22px;padding:23px}
          strong{display:block;font:700 clamp(23px,7vw,34px) monospace;letter-spacing:4px;color:#ebd9ff;user-select:all;margin-top:12px}
          a{display:block;background:#d2b5ff;color:#20162f;padding:15px;border-radius:14px;text-decoration:none;font-weight:bold}
        </style></head><body><main>
        <small>剧 光　/　好 友 邀 请</small><h1>%s</h1>
        <p>首次注册可得 100 积分。使用好友的分享码，好友可再得 10 积分。</p>
        <section>你的好友分享码<strong>%s</strong></section>
        <a href="%s">打开剧光 App</a>
        <p>已安装时点击打开，分享码会自动带入。若尚未安装，请先长按复制分享码，安装后在首次登录时填写。</p>
        </main></body></html>
        """
            .formatted(title, code, link);
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .header(
            "Content-Security-Policy",
            "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri"
                + " 'none'")
        .contentType(MediaType.parseMediaType("text/html;charset=UTF-8"))
        .body(html);
  }
}
