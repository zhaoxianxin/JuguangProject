package com.juguang.admin;

import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.auth.*;
import com.juguang.catalog.*;
import com.juguang.common.*;
import jakarta.servlet.http.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
public class OperationController {
  final Db db;
  final Auth auth;
  final Catalog catalog;

  public OperationController(Db d, Auth a, Catalog c) {
    db = d;
    auth = a;
    catalog = c;
  }

  public record Hotword(
      String word,
      int sortOrder,
      Instant startsAt,
      Instant endsAt,
      Boolean enabled,
      Long version) {}

  @GetMapping("/admin/v1/search-hotwords")
  @Transactional(readOnly = true)
  Object hotwords(@ModelAttribute AdminPage.Query paging, HttpServletRequest request) {
    auth.admin(request, "campaign:write");
    return ok(
        AdminPage.query(
            db,
            paging,
            "SELECT * FROM search_hotword ORDER BY sort_order,id DESC",
            "SELECT COUNT(*) n FROM search_hotword",
            100,
            rows ->
                rows.stream()
                    .map(
                        x ->
                            map(
                                "id",
                                x.get("id").toString(),
                                "word",
                                x.get("word"),
                                "sortOrder",
                                x.get("sort_order"),
                                "enabled",
                                com.juguang.commerce.Commerce.flag(x.get("enabled")),
                                "startsAt",
                                ((Timestamp) x.get("starts_at")).toInstant().toString(),
                                "endsAt",
                                ((Timestamp) x.get("ends_at")).toInstant().toString(),
                                "version",
                                x.get("version")))
                    .toList()));
  }

  @PostMapping("/admin/v1/search-hotwords")
  @Transactional
  Object addWord(@RequestBody Hotword word, HttpServletRequest request) {
    return saveWord(null, word, auth.admin(request, "campaign:write"));
  }

  @PatchMapping("/admin/v1/search-hotwords/{id}")
  @Transactional
  Object editWord(@PathVariable long id, @RequestBody Hotword word, HttpServletRequest request) {
    return saveWord(id, word, auth.admin(request, "campaign:write"));
  }

  private Object saveWord(Long id, Hotword h, long actor) {
    check(
        h.word != null
            && !h.word.isBlank()
            && h.word.length() <= 64
            && h.sortOrder >= 0
            && h.startsAt != null
            && h.endsAt != null
            && h.endsAt.isAfter(h.startsAt)
            && h.enabled != null,
        400,
        "INVALID_ARGUMENT",
        "请检查热词、排序和生效时间");
    String word = h.word.strip();
    try {
      if (id == null) {
        id =
            db.id(
                "INSERT INTO search_hotword(word,sort_order,enabled,starts_at,ends_at)"
                    + " VALUES(?,?,?,?,?)",
                word,
                h.sortOrder,
                h.enabled,
                Timestamp.from(h.startsAt),
                Timestamp.from(h.endsAt));
      } else {
        check(
            h.version != null
                && db.update(
                        "UPDATE search_hotword SET"
                            + " word=?,sort_order=?,enabled=?,starts_at=?,ends_at=?,version=version+1"
                            + " WHERE id=? AND version=?",
                        word,
                        h.sortOrder,
                        h.enabled,
                        Timestamp.from(h.startsAt),
                        Timestamp.from(h.endsAt),
                        id,
                        h.version)
                    == 1,
            409,
            "VERSION_CONFLICT",
            "热词已修改，请刷新后重试");
      }
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw new Failure(409, "WORD_EXISTS", "热词已存在，请编辑已有记录");
    }
    catalog.audit(
        actor,
        "search.hotword.save",
        "search_hotword",
        id,
        map("word", word, "enabled", h.enabled, "sortOrder", h.sortOrder));
    return ok(map("id", id.toString()));
  }

  @DeleteMapping("/admin/v1/search-hotwords/{id}")
  @Transactional
  Object deleteWord(@PathVariable long id, @RequestParam long version, HttpServletRequest request) {
    long actor = auth.admin(request, "campaign:write");
    check(
        db.update(
                "DELETE FROM search_hotword WHERE id=? AND version=? AND enabled=FALSE",
                id,
                version)
            == 1,
        409,
        "VERSION_CONFLICT",
        "请先停用热词并刷新列表");
    catalog.audit(actor, "search.hotword.delete", "search_hotword", id, map("version", version));
    return ok(map("id", "" + id));
  }

  public record Slot(
      String title,
      String slotType,
      long dramaId,
      int sortOrder,
      Instant startsAt,
      Instant endsAt,
      String status,
      long expectedVersion) {}

  void validate(Slot s) {
    check(
        s.title != null
            && !s.title.isBlank()
            && s.title.length() <= 100
            && s.startsAt != null
            && s.endsAt != null
            && s.endsAt.isAfter(s.startsAt)
            && List.of("DRAFT", "PUBLISHED", "OFFLINE").contains(s.status)
            && List.of("BANNER", "FEATURED").contains(s.slotType),
        400,
        "INVALID_ARGUMENT",
        "请补全标题、时间、类型与状态");
    catalog.detail(s.dramaId, 0);
  }

  @GetMapping("/admin/v1/operation-slots")
  @Transactional(readOnly = true)
  Object slots(@ModelAttribute AdminPage.Query paging, HttpServletRequest q) {
    auth.admin(q, "campaign:write");
    return ok(
        AdminPage.query(
            db,
            paging,
            "SELECT id,title,slot_type,drama_id,sort_order,starts_at,ends_at,status,version FROM"
                + " operation_slot ORDER BY sort_order,id DESC",
            "SELECT COUNT(*) n FROM operation_slot",
            0,
            rows ->
                rows.stream()
                    .map(
                        s ->
                            map(
                                "id",
                                s.get("id").toString(),
                                "title",
                                s.get("title"),
                                "slotType",
                                s.get("slot_type"),
                                "dramaId",
                                s.get("drama_id").toString(),
                                "status",
                                s.get("status"),
                                "version",
                                s.get("version"),
                                "sortOrder",
                                s.get("sort_order"),
                                "startsAt",
                                ((Timestamp) s.get("starts_at")).toInstant().toString(),
                                "endsAt",
                                ((Timestamp) s.get("ends_at")).toInstant().toString()))
                    .toList()));
  }

  @PostMapping("/admin/v1/operation-slots")
  @Transactional
  Object create(@RequestBody Slot s, HttpServletRequest q) {
    long actor = auth.admin(q, "campaign:write");
    validate(s);
    long id =
        db.id(
            "INSERT INTO"
                + " operation_slot(slot_type,title,drama_id,sort_order,starts_at,ends_at,status,created_by)"
                + " VALUES(?,?,?,?,?,?,?,?)",
            s.slotType,
            s.title,
            s.dramaId,
            s.sortOrder,
            Timestamp.from(s.startsAt),
            Timestamp.from(s.endsAt),
            s.status,
            actor);
    catalog.audit(actor, "campaign.create", "slot", id, map("dramaId", "" + s.dramaId));
    return ok(map("id", "" + id));
  }

  @PatchMapping("/admin/v1/operation-slots/{id}")
  @Transactional
  Object change(@PathVariable long id, @RequestBody Slot s, HttpServletRequest q) {
    long actor = auth.admin(q, "campaign:write");
    validate(s);
    int n =
        db.update(
            "UPDATE operation_slot SET"
                + " slot_type=?,title=?,drama_id=?,sort_order=?,starts_at=?,ends_at=?,status=?,version=version+1"
                + " WHERE id=? AND version=?",
            s.slotType,
            s.title,
            s.dramaId,
            s.sortOrder,
            Timestamp.from(s.startsAt),
            Timestamp.from(s.endsAt),
            s.status,
            id,
            s.expectedVersion);
    check(n == 1, 409, "REVISION_CONFLICT", "运营位已变化");
    catalog.audit(actor, "campaign.change", "slot", id, map("status", s.status));
    return ok(map("id", "" + id));
  }

  @GetMapping("/api/v1/operations")
  Object publicSlots() {
    var rows =
        db.list(
            Catalog.SELECT
                + " JOIN operation_slot os ON os.drama_id=d.id WHERE "
                + Catalog.VISIBLE
                + " AND os.status='PUBLISHED' AND os.starts_at<=UTC_TIMESTAMP(3) AND"
                + " os.ends_at>UTC_TIMESTAMP(3) ORDER BY os.sort_order,os.id DESC LIMIT 10");
    return ok(rows.stream().map(catalog::card).toList());
  }
}
