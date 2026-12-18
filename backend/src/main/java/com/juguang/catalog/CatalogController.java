package com.juguang.catalog;

import static com.juguang.common.Api.ok;

import com.juguang.auth.*;
import com.juguang.common.*;
import jakarta.servlet.http.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
public class CatalogController {
  final Catalog c;
  final Auth auth;
  final Db db;
  final Idempotency idem;

  public CatalogController(Catalog c, Auth a, Db d, Idempotency i) {
    this.c = c;
    auth = a;
    db = d;
    idem = i;
  }

  @GetMapping(value = "/api/v1/rankings", params = "period=week")
  Object weekly(@RequestParam(defaultValue = "10") int limit) {
    return ok(c.weeklyFavorites(limit));
  }

  @GetMapping({"/api/v1/feed", "/api/v1/search", "/api/v1/rankings"})
  Object feed(
      @RequestParam(required = false) String q,
      @RequestParam(required = false) Long categoryId,
      @RequestParam(required = false) String cursor,
      @RequestParam(defaultValue = "20") int limit) {
    return ok(c.listing(q, categoryId, cursor, limit));
  }

  @GetMapping("/api/v1/categories")
  Object categories() {
    return ok(
        db.list("SELECT id,name,code FROM category WHERE enabled=1 ORDER BY sort_order").stream()
            .map(
                x ->
                    Db.map(
                        "id", x.get("id").toString(), "name", x.get("name"), "code", x.get("code")))
            .toList());
  }

  @GetMapping("/api/v1/search/hotwords")
  Object hotwords() {
    return ok(
        db
            .list(
                "SELECT word FROM search_hotword WHERE enabled=1 AND starts_at<=UTC_TIMESTAMP(3)"
                    + " AND ends_at>UTC_TIMESTAMP(3) ORDER BY sort_order,id DESC LIMIT 10")
            .stream()
            .map(x -> x.get("word"))
            .toList());
  }

  @GetMapping("/api/v1/dramas/{id}")
  Object detail(@PathVariable long id, HttpServletRequest q) {
    return ok(c.detail(id, auth.user(q, false)));
  }

  @GetMapping("/api/v1/dramas/{id}/episodes")
  Object episodes(@PathVariable long id) {
    return ok(c.episodes(id));
  }

  @GetMapping("/admin/v1/dramas")
  Object adminList(
      @ModelAttribute AdminPage.Query paging,
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String status,
      @RequestParam(required = false) String reviewStatus,
      HttpServletRequest request) {
    auth.admin(request, "catalog:read");
    return ok(c.adminList(paging, q, status, reviewStatus));
  }

  @PostMapping("/admin/v1/dramas")
  Object create(@RequestBody Catalog.Draft d, HttpServletRequest q) {
    return ok(c.create(auth.admin(q, "catalog:write"), d));
  }

  @DeleteMapping("/admin/v1/dramas/{id}")
  Object delete(@PathVariable long id, @RequestBody Version v, HttpServletRequest q) {
    return ok(c.delete(id, v.expectedVersion(), auth.admin(q, "catalog:write")));
  }

  @PostMapping("/admin/v1/dramas/{id}/revisions")
  Object clone(@PathVariable long id, HttpServletRequest q) {
    return ok(c.cloneRevision(id, auth.admin(q, "catalog:write")));
  }

  @GetMapping("/admin/v1/revisions/{id}")
  Object revision(@PathVariable long id, HttpServletRequest q) {
    auth.admin(q, "catalog:read");
    return ok(c.revision(id));
  }

  public record Update(long expectedVersion, Catalog.Draft content) {}

  @PatchMapping("/admin/v1/revisions/{id}")
  Object update(@PathVariable long id, @RequestBody Update d, HttpServletRequest q) {
    return ok(c.update(id, d.expectedVersion, auth.admin(q, "catalog:write"), d.content));
  }

  public record Episode(
      int episodeNo, String title, long assetId, Boolean isFree, Integer creditCost) {}

  @PostMapping("/admin/v1/revisions/{id}/episodes")
  Object episode(@PathVariable long id, @RequestBody Episode e, HttpServletRequest q) {
    return ok(
        c.addEpisode(
            id,
            e.episodeNo,
            e.title,
            e.assetId,
            auth.admin(q, "catalog:write"),
            e.isFree,
            e.creditCost));
  }

  public record EpisodeUpdate(
      long expectedVersion,
      int episodeNo,
      String title,
      long assetId,
      Boolean isFree,
      Integer creditCost) {}

  @PatchMapping("/admin/v1/revisions/{id}/episodes/{episodeId}")
  Object updateEpisode(
      @PathVariable long id,
      @PathVariable long episodeId,
      @RequestBody EpisodeUpdate e,
      HttpServletRequest q) {
    return ok(
        c.updateEpisode(
            id,
            episodeId,
            e.expectedVersion,
            e.episodeNo,
            e.title,
            e.assetId,
            auth.admin(q, "catalog:write"),
            e.isFree,
            e.creditCost));
  }

  @DeleteMapping("/admin/v1/revisions/{id}/episodes/{episodeId}")
  Object deleteEpisode(
      @PathVariable long id,
      @PathVariable long episodeId,
      @RequestBody Version v,
      HttpServletRequest q) {
    return ok(c.deleteEpisode(id, episodeId, v.expectedVersion, auth.admin(q, "catalog:write")));
  }

  public record Version(long expectedVersion) {}

  public record Review(long expectedVersion, String decision, String comment) {}

  public record Publish(long revisionId, long expectedVersion, String publishAt) {}

  public record Offline(long expectedVersion, String reason) {}

  @PostMapping("/admin/v1/revisions/{id}/submit")
  Object submit(@PathVariable long id, @RequestBody Version v, HttpServletRequest q) {
    return ok(c.submit(id, v.expectedVersion, auth.admin(q, "catalog:write")));
  }

  @PostMapping("/admin/v1/revisions/{id}/review")
  Object review(@PathVariable long id, @RequestBody Review r, HttpServletRequest q) {
    return ok(
        c.review(id, r.expectedVersion, auth.admin(q, "moderation:review"), r.decision, r.comment));
  }

  @PostMapping("/admin/v1/dramas/{id}/publish")
  Object publish(
      @PathVariable long id,
      @RequestBody Publish r,
      @RequestHeader("Idempotency-Key") String key,
      HttpServletRequest q) {

    long aid = auth.admin(q, "catalog:publish");
    return ok(
        idem.run(
            "admin:" + aid,
            "publish/" + id,
            key,
            r,
            () ->
                r.publishAt == null
                    ? c.publish(id, r.revisionId, r.expectedVersion, aid)
                    : c.schedule(
                        id,
                        r.revisionId,
                        r.expectedVersion,
                        aid,
                        java.time.Instant.parse(r.publishAt))));
  }

  @PostMapping("/admin/v1/dramas/{id}/offline")
  Object offline(@PathVariable long id, @RequestBody Offline r, HttpServletRequest q) {
    return ok(c.offline(id, r.expectedVersion, auth.admin(q, "catalog:offline"), r.reason));
  }
}
