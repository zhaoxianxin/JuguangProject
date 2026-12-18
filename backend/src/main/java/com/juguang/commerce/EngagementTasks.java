package com.juguang.commerce;

import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.common.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class EngagementTasks {
  final Db db;
  final Commerce commerce;
  final TransactionTemplate tx;
  static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
  static final String LIVE =
      "status='PUBLISHED' AND starts_at<=UTC_TIMESTAMP(3) AND ends_at>UTC_TIMESTAMP(3)";
  static final String ORDER = "score DESC,score_at,user_id";

  public EngagementTasks(Db db, Commerce commerce, TransactionTemplate tx) {
    this.db = db;
    this.commerce = commerce;
    this.tx = tx;
  }

  public record Tier(int through, int points) {}

  public record Rules(
      Integer days,
      Integer dailyPoints,
      Integer completionPoints,
      Boolean consecutive,
      Integer categoryGoal,
      Integer episodeGoal,
      Integer secondsGoal,
      Integer minPercent,
      Integer participationPoints,
      List<Tier> tiers) {
    public Rules {
      days = Objects.requireNonNullElse(days, 7);
      dailyPoints = Objects.requireNonNullElse(dailyPoints, 1);
      completionPoints = Objects.requireNonNullElse(completionPoints, 10);
      consecutive = Boolean.TRUE.equals(consecutive);
      categoryGoal = Objects.requireNonNullElse(categoryGoal, 0);
      episodeGoal = Objects.requireNonNullElse(episodeGoal, 0);
      secondsGoal = Objects.requireNonNullElse(secondsGoal, 0);
      minPercent = Objects.requireNonNullElse(minPercent, 100);
      participationPoints = Objects.requireNonNullElse(participationPoints, 0);
      tiers = Objects.requireNonNullElse(tiers, List.of());
    }

    void validate(String kind) {
      if (kind.equals("CHECKIN")) {
        check(
            days >= 1
                && days <= 3660
                && dailyPoints > 0
                && dailyPoints <= 1000000
                && completionPoints > 0
                && completionPoints <= 1000000,
            400,
            "INVALID_SIGN_RULES",
            "签到须为 1 至 3660 次，每次奖励与完成奖励须为 1 至 100 万积分");
        return;
      }
      check(
          categoryGoal >= 0
              && categoryGoal <= 10000
              && episodeGoal >= 0
              && episodeGoal <= 1000000
              && secondsGoal >= 0
              && secondsGoal <= 31536000
              && (categoryGoal > 0 || episodeGoal > 0 || secondsGoal > 0)
              && minPercent >= 0
              && minPercent <= 100
              && participationPoints >= 0
              && participationPoints <= 1000000,
          400,
          "INVALID_GOALS",
          "请设置至少一项正数观看目标、有效的参与奖及 0 至 100% 的排名门槛");
      check(
          tiers != null && !tiers.isEmpty() && tiers.size() <= 50,
          400,
          "INVALID_TIERS",
          "请配置 1 至 50 档排名奖");
      int last = 0;
      for (Tier tier : tiers) {
        check(
            tier != null
                && tier.through > last
                && tier.through <= 1000000
                && tier.points > 0
                && tier.points <= 1000000,
            400,
            "INVALID_TIERS",
            "各档截止名次须递增，名次和积分均须为 1 至 100 万");
        last = tier.through;
      }
    }

    int score(long categories, long episodes, long ms) {
      int n = 0;
      double sum = 0;
      if (categoryGoal > 0) {
        sum += Math.min(1, categories / (double) categoryGoal);
        n++;
      }
      if (episodeGoal > 0) {
        sum += Math.min(1, episodes / (double) episodeGoal);
        n++;
      }
      if (secondsGoal > 0) {
        sum += Math.min(1, ms / (secondsGoal * 1000d));
        n++;
      }
      return (int) Math.floor(10000 * sum / n);
    }

    int prize(long rank, long score) {
      if (rank > 0 && score >= minPercent * 100L)
        for (var tier : tiers) if (rank <= tier.through) return tier.points;
      return participationPoints;
    }
  }

  Rules rules(Map<String, Object> t) {
    return db.mapper.readValue(t.get("rules").toString(), Rules.class);
  }

  static String iso(Object t) {
    return t == null ? null : ((Timestamp) t).toInstant().toString();
  }

  static LocalDate today() {
    return LocalDate.now(ZONE);
  }

  static LocalDate day(Object d) {
    return d == null ? null : LocalDate.parse(d.toString());
  }

  static boolean live(Map<String, Object> t) {
    var now = Instant.now();
    return "PUBLISHED".equals(t.get("status"))
        && !((Timestamp) t.get("starts_at")).toInstant().isAfter(now)
        && ((Timestamp) t.get("ends_at")).toInstant().isAfter(now);
  }

  Map<String, Object> summary(Map<String, Object> t) {
    return map(
        "id",
        t.get("id").toString(),
        "title",
        t.get("title"),
        "type",
        t.get("kind"),
        "startsAt",
        iso(t.get("starts_at")),
        "endsAt",
        iso(t.get("ends_at")),
        "rules",
        rules(t),
        "iconUrl",
        t.get("icon_id") == null ? null : "/api/v1/tasks/" + t.get("id") + "/icon",
        "active",
        live(t),
        "settled",
        t.get("settled_at") != null,
        "offline",
        "OFFLINE".equals(t.get("status")));
  }

  Map<String, Object> view(Map<String, Object> t, long uid, boolean detail) {
    var out = summary(t);
    long id = db.number(t, "id");
    var list =
        uid == 0
            ? List.<Map<String, Object>>of()
            : db.list("SELECT * FROM task_member WHERE task_id=? AND user_id=?", id, uid);
    var m = list.isEmpty() ? null : list.getFirst();
    var rule = rules(t);
    boolean signed = "CHECKIN".equals(t.get("kind"));
    boolean completed = m != null && m.get("completed_at") != null;
    LocalDate last = m == null ? null : day(m.get("last_day"));
    long days = m == null ? 0 : db.number(m, "days_done");
    if (last != null
        && rule.consecutive
        && !completed
        && live(t)
        && last.isBefore(today().minusDays(1))) days = 0;
    out.putAll(
        map(
            "joined",
            m != null,
            "completed",
            completed,
            "awarded",
            m != null && m.get("awarded_at") != null,
            "reward",
            m == null ? 0 : m.get("reward"),
            "daysDone",
            days,
            "signedToday",
            today().equals(last),
            "categories",
            m == null ? 0 : m.get("categories"),
            "episodes",
            m == null ? 0 : m.get("episodes"),
            "watchMs",
            m == null ? 0 : m.get("watch_ms"),
            "score",
            m == null ? 0 : m.get("score"),
            "rank",
            m == null ? null : m.get("final_rank")));
    if (detail && signed)
      out.put(
          "dates",
          db
              .list(
                  "SELECT sign_day FROM task_attendance WHERE task_id=? AND user_id=? ORDER BY"
                      + " sign_day",
                  id,
                  uid)
              .stream()
              .map(x -> x.get("sign_day").toString())
              .toList());
    if (detail && !signed) {
      var leaders =
          db.list(
              "SELECT m.user_id,m.score,u.nickname FROM task_member m JOIN app_user u ON"
                  + " u.id=m.user_id WHERE m.task_id=? ORDER BY m.score DESC,m.score_at,m.user_id"
                  + " LIMIT 10",
              id);
      out.put(
          "leaders",
          leaders.stream()
              .map(
                  x ->
                      map(
                          "name",
                          masked(x.get("nickname")),
                          "score",
                          x.get("score"),
                          "me",
                          uid == db.number(x, "user_id")))
              .toList());
      if (m != null && m.get("final_rank") == null)
        out.put(
            "rank",
            db.one(
                    "SELECT 1+COUNT(*) place FROM task_member WHERE task_id=? AND (score>? OR"
                        + " (score=? AND (score_at,user_id)<(?,?)))",
                    id,
                    m.get("score"),
                    m.get("score"),
                    m.get("score_at"),
                    uid)
                .get("place"));
    }
    return out;
  }

  static String masked(Object raw) {
    String name = Objects.toString(raw, "").strip();
    return (name.isEmpty() ? "剧友" : name.substring(0, name.offsetByCodePoints(0, 1))) + "***";
  }

  private void join(long id, long uid) {
    db.update(
        "INSERT INTO task_member(task_id,user_id) VALUES(?,?) ON DUPLICATE KEY UPDATE"
            + " user_id=task_member.user_id",
        id,
        uid);
  }

  Object checkin(long uid) {
    db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE", uid);
    var list =
        db.list("SELECT * FROM engagement_task WHERE kind='CHECKIN' AND " + LIVE + " FOR SHARE");
    if (list.isEmpty()) return null;
    var task = list.getFirst();
    long id = db.number(task, "id");
    var r = rules(task);
    join(id, uid);
    var m = db.one("SELECT * FROM task_member WHERE task_id=? AND user_id=? FOR UPDATE", id, uid);
    var now = today();
    var last = day(m.get("last_day"));
    if (m.get("completed_at") != null || now.equals(last)) return null;
    int days =
        (r.consecutive && !now.minusDays(1).equals(last)) ? 1 : 1 + (int) db.number(m, "days_done");
    db.update("INSERT INTO task_attendance(task_id,user_id,sign_day) VALUES(?,?,?)", id, uid, now);
    db.update(
        "UPDATE task_member SET days_done=?,last_day=?,completed_at=IF(?,UTC_TIMESTAMP(3),NULL)"
            + " WHERE task_id=? AND user_id=?",
        days,
        now,
        days >= r.days,
        id,
        uid);
    commerce.credit(uid, r.dailyPoints, "TASK_DAILY", "task:day:" + id + ":" + now);
    return view(task, uid, false);
  }

  Object claim(long uid, long id) {
    db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE", uid);
    var t =
        db.one(
            "SELECT * FROM engagement_task WHERE id=? AND kind='CHECKIN' AND published_at IS NOT"
                + " NULL",
            id);
    var m = db.one("SELECT * FROM task_member WHERE task_id=? AND user_id=? FOR UPDATE", id, uid);
    check(m.get("completed_at") != null, 409, "TASK_INCOMPLETE", "尚未完成签到任务");
    if (m.get("awarded_at") == null) {
      int points = rules(t).completionPoints;
      commerce.credit(uid, points, "TASK_COMPLETE", "task:complete:" + id);
      db.update(
          "UPDATE task_member SET awarded_at=UTC_TIMESTAMP(3),reward=? WHERE task_id=? AND"
              + " user_id=?",
          points,
          id,
          uid);
    }
    return view(t, uid, true);
  }

  // Called only for a validated monotonic playback report while holding the viewer lock.
  public void recordViewing(
      long uid, Map<String, Object> session, Map<String, Object> episode, long position) {
    long delta = position - db.number(session, "task_position_ms");
    if (delta <= 0) return;
    var live =
        db.list("SELECT * FROM engagement_task WHERE kind='VIDEO' AND " + LIVE + " FOR SHARE");
    if (live.isEmpty()) return;
    var t = live.getFirst();
    long id = db.number(t, "id");
    var start =
        Collections.max(List.of((Timestamp) t.get("starts_at"), (Timestamp) t.get("published_at")));
    if (((Timestamp) session.get("updated_at")).before(start))
      delta = Math.min(delta, Math.max(0, System.currentTimeMillis() - start.getTime()));
    if (delta <= 0) return;
    join(id, uid);
    var m = db.one("SELECT * FROM task_member WHERE task_id=? AND user_id=? FOR UPDATE", id, uid);
    if (m.get("completed_at") != null) return;
    long episodes =
        db.number(m, "episodes")
            + item(id, uid, "ep:" + session.get("drama_id") + ":" + session.get("episode_no"));
    long categories = db.number(m, "categories");
    var ids = (List<?>) db.parse(episode.get("category_ids"));
    if (ids.isEmpty()) categories += item(id, uid, "type:" + episode.get("content_type"));
    else for (var category : ids) categories += item(id, uid, "cat:" + category);
    long ms = db.number(m, "watch_ms") + delta;
    int score = rules(t).score(categories, episodes, ms);
    db.update(
        "UPDATE task_member SET"
            + " categories=?,episodes=?,watch_ms=?,score_at=IF(score<?,UTC_TIMESTAMP(3),score_at),score=?,completed_at=IF(?,UTC_TIMESTAMP(3),NULL)"
            + " WHERE task_id=? AND user_id=?",
        categories,
        episodes,
        ms,
        score,
        score,
        score == 10000,
        id,
        uid);
  }

  private int item(long id, long uid, String key) {
    return db.update(
        "INSERT IGNORE INTO task_view_item(task_id,user_id,item_key) VALUES(?,?,?)", id, uid, key);
  }

  // Freeze ranks before paying. Each payout commits separately so a restart resumes unpaid rows.
  @Scheduled(fixedDelay = 15000)
  public void settle() {
    for (var row :
        db.list(
            "SELECT id FROM engagement_task WHERE kind='VIDEO' AND (status='OFFLINE' OR"
                + " (status='PUBLISHED' AND ends_at<=UTC_TIMESTAMP(3))) AND settled_at IS NULL"
                + " ORDER BY id LIMIT 10")) {
      long id = db.number(row, "id");
      var rule =
          tx.execute(
              s -> {
                var t = db.one("SELECT * FROM engagement_task WHERE id=? FOR UPDATE", id);
                if (t.get("settled_at") != null) return null;
                if (t.get("ranked_at") == null) {
                  db.update(
                      "UPDATE task_member m JOIN (SELECT user_id,ROW_NUMBER() OVER(ORDER BY "
                          + ORDER
                          + ") place_no FROM task_member WHERE task_id=?) ranked ON"
                          + " ranked.user_id=m.user_id SET m.final_rank=ranked.place_no WHERE"
                          + " m.task_id=?",
                      id,
                      id);
                  db.update("UPDATE engagement_task SET ranked_at=UTC_TIMESTAMP(3) WHERE id=?", id);
                }
                return rules(t);
              });
      if (rule == null) continue;
      for (var entry :
          db.list(
              "SELECT user_id FROM task_member WHERE task_id=? AND awarded_at IS NULL ORDER BY"
                  + " user_id LIMIT 200",
              id)) {
        long uid = db.number(entry, "user_id");
        tx.executeWithoutResult(
            s -> {
              db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE", uid);
              var m =
                  db.one(
                      "SELECT * FROM task_member WHERE task_id=? AND user_id=? FOR UPDATE",
                      id,
                      uid);
              if (m.get("awarded_at") != null) return;
              int points = rule.prize(db.number(m, "final_rank"), db.number(m, "score"));
              if (points > 0) commerce.credit(uid, points, "TASK_VIDEO", "task:video:" + id);
              db.update(
                  "UPDATE task_member SET reward=?,awarded_at=UTC_TIMESTAMP(3) WHERE task_id=? AND"
                      + " user_id=?",
                  points,
                  id,
                  uid);
            });
      }
      db.update(
          "UPDATE engagement_task SET settled_at=UTC_TIMESTAMP(3) WHERE id=? AND NOT EXISTS(SELECT"
              + " 1 FROM task_member WHERE task_id=? AND awarded_at IS NULL)",
          id,
          id);
    }
  }
}
