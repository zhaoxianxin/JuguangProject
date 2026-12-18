package com.juguang.auth;

import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.common.*;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import jakarta.servlet.http.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Auth {
  final Db db;
  final com.juguang.commerce.Commerce commerce;
  final StoreIdentity identity;
  final Crypto crypto;
  final BCryptPasswordEncoder passwords;
  final JwtEncoder encoder;
  final NimbusJwtDecoder decoder;

  public Auth(
      Db db,
      Crypto c,
      BCryptPasswordEncoder p,
      com.juguang.commerce.Commerce commerce,
      StoreIdentity identity) {
    this.commerce = commerce;
    this.identity = identity;
    this.db = db;
    crypto = c;
    passwords = p;
    encoder = new NimbusJwtEncoder(new ImmutableSecret<>(c.key()));
    decoder =
        NimbusJwtDecoder.withSecretKey(new javax.crypto.spec.SecretKeySpec(c.key(), "HmacSHA256"))
            .macAlgorithm(MacAlgorithm.HS256)
            .build();
    decoder.setJwtValidator(new JwtTimestampValidator(Duration.ZERO));
  }

  private final long accessSeconds =
      Long.parseLong(System.getenv().getOrDefault("DRAMA_ACCESS_TOKEN_SECONDS", "60"));
  private final long refreshSeconds =
      Long.parseLong(System.getenv().getOrDefault("DRAMA_REFRESH_TOKEN_SECONDS", "86400"));

  private Jwt access(HttpServletRequest req, String realm) {
    try {
      String header = req.getHeader("Authorization");
      check(header != null && header.startsWith("Bearer "), 401, "AUTH_EXPIRED", "请重新登录");
      Jwt jwt = decoder.decode(header.substring(7));
      check(
          "juguang-local".equals(jwt.getClaimAsString("iss"))
              && jwt.getAudience().contains(realm)
              && "access-v2".equals(jwt.getClaimAsString("type")),
          401,
          "AUTH_EXPIRED",
          "登录已失效");
      return jwt;
    } catch (Exception e) {
      throw new Failure(401, "AUTH_EXPIRED", "登录已失效");
    }
  }

  private Map<String, Object> activeSession(String realm, long sid, boolean lock) {
    String owner = realm.equals("admin") ? "admin" : "user";
    String users = realm.equals("admin") ? "admin_user" : "app_user";
    var rows =
        db.list(
            "SELECT s.* FROM "
                + realm
                + "_session s JOIN "
                + users
                + " u ON u.id=s."
                + owner
                + "_id WHERE s.id=? AND s.revoked_at IS NULL AND s.expires_at>UTC_TIMESTAMP(3) AND"
                + " u.status='ACTIVE'"
                + (lock ? " FOR UPDATE" : ""),
            sid);
    check(!rows.isEmpty(), 401, "AUTH_EXPIRED", "登录已失效");
    return rows.getFirst();
  }

  public long appLoginId(HttpServletRequest request) {
    return Long.parseLong(access(request, "app").getClaimAsString("sid"));
  }

  public long user(HttpServletRequest request, boolean required) {
    if (!required && request.getHeader("Authorization") == null) return 0;
    Jwt jwt = access(request, "app");
    var session = activeSession("app", Long.parseLong(jwt.getClaimAsString("sid")), false);
    long id = db.number(session, "user_id");
    check(jwt.getSubject().equals("" + id), 401, "AUTH_EXPIRED", "登录已失效");
    return id;
  }

  public long admin(HttpServletRequest req, String permission) {
    Jwt jwt = access(req, "admin");
    var session = activeSession("admin", Long.parseLong(jwt.getClaimAsString("sid")), false);
    long id = db.number(session, "admin_id");
    check(jwt.getSubject().equals("" + id), 401, "AUTH_EXPIRED", "登录已失效");
    if (permission != null)
      check(permissions(id).contains(permission), 403, "PERMISSION_DENIED", "缺少操作权限：" + permission);
    return id;
  }

  public List<String> permissions(long id) {
    return db
        .list(
            "SELECT DISTINCT p.code FROM admin_permission p JOIN admin_role_permission rp ON"
                + " rp.permission_id=p.id JOIN admin_role r ON r.id=rp.role_id JOIN admin_user_role"
                + " ur ON ur.role_id=r.id WHERE ur.admin_id=? AND r.enabled=1",
            id)
        .stream()
        .map(x -> x.get("code").toString())
        .toList();
  }

  @Transactional
  public Map<String, Object> challenge(String phone, String device, String ip) {
    check("true".equals(System.getenv("DRAMA_LOCAL_MODE")), 503, "SMS_UNAVAILABLE", "尚未配置正式短信服务");
    check(
        phone.matches("1990000[0-9]{4}"), 400, "LOCAL_TEST_PHONE_ONLY", "本地模式仅允许 1990000 开头的测试号码");
    rate("sms-phone:" + phone, 60, 1);
    rate("sms-day:" + phone, 86400, 10);
    rate("sms-ip:" + ip, 60, 20);
    long id =
        db.id(
            "INSERT INTO sms_challenge(phone_hmac,code_hmac,purpose,ip_hash,device_hash,expires_at)"
                + " VALUES(?,?,'LOGIN',?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 5 MINUTE))",
            crypto.hmac("phone:" + phone),
            crypto.hmac("sms:123456"),
            crypto.hmac(ip),
            crypto.hash(device));
    return map("challengeId", "" + id, "retryAfterSeconds", 60);
  }

  public void rate(String key, int seconds, int limit) {
    long window = Instant.now().getEpochSecond() / seconds * seconds;
    byte[] hash = crypto.hmac("rate:" + key);
    var start = Timestamp.from(Instant.ofEpochSecond(window));
    db.update(
        "INSERT INTO rate_limit_bucket(scope_key,window_start,count_value,expires_at)"
            + " VALUES(?,?,0,?) ON DUPLICATE KEY UPDATE scope_key=scope_key",
        hash,
        start,
        Timestamp.from(Instant.ofEpochSecond(window + seconds)));
    int n =
        db.update(
            "UPDATE rate_limit_bucket SET count_value=count_value+1 WHERE scope_key=? AND"
                + " window_start=? AND count_value<?",
            hash,
            start,
            limit);
    check(n == 1, 429, "RATE_LIMITED", "操作频繁，请稍后重试");
  }

  @Transactional
  public void adminLogout(HttpServletRequest request) {
    admin(request, null);
    revoke("admin", Long.parseLong(access(request, "admin").getClaimAsString("sid")));
  }

  private void revoke(String realm, long sid) {
    db.update("UPDATE " + realm + "_session SET revoked_at=UTC_TIMESTAMP(3) WHERE id=?", sid);
  }

  // Keep failed verification attempts, but roll back account creation and challenge
  // consumption together if an invitation is invalid.
  private static final class InvalidSms extends Failure {
    InvalidSms() { super(401, "INVALID_CODE", "验证码错误"); }
  }

  @Transactional(noRollbackFor = InvalidSms.class)
  public Map<String, Object> login(long challenge, String code, String phone, String device, String inviteCode) {
    var row = db.one("SELECT * FROM sms_challenge WHERE id=? FOR UPDATE", challenge);
    check(
        row.get("consumed_at") == null
            && ((Timestamp) row.get("expires_at")).toInstant().isAfter(Instant.now())
            && db.number(row, "attempts") < 5,
        401,
        "INVALID_CODE",
        "验证码已失效");
    db.update("UPDATE sms_challenge SET attempts=attempts+1 WHERE id=?", challenge);
    if (!(
        java.security.MessageDigest.isEqual(
                (byte[]) row.get("phone_hmac"), crypto.hmac("phone:" + phone))
            && java.security.MessageDigest.isEqual(
                (byte[]) row.get("device_hash"), crypto.hash(device))
            && java.security.MessageDigest.isEqual(
                (byte[]) row.get("code_hmac"), crypto.hmac("sms:" + code)))) throw new InvalidSms();
    db.update("UPDATE sms_challenge SET consumed_at=UTC_TIMESTAMP(3) WHERE id=?", challenge);
    db.update(
        "INSERT INTO app_user(phone_cipher,phone_hmac,nickname) VALUES(?,?,?) ON DUPLICATE KEY"
            + " UPDATE id=LAST_INSERT_ID(id)",
        crypto.encrypt(phone),
        crypto.hmac("phone:" + phone),
        "剧友" + phone.substring(7));
    var user = db.one("SELECT * FROM app_user WHERE phone_hmac=?", crypto.hmac("phone:" + phone));
    check("ACTIVE".equals(user.get("status")), 403, "ACCOUNT_DISABLED", "账号暂不可用");
    long uid = db.number(user, "id");
    commerce.register(uid, inviteCode);
    long sid =
        db.id(
            "INSERT INTO app_session(user_id,device_id,expires_at)" + " VALUES(?,?,?)",
            uid,
            device,
            Timestamp.from(Instant.now().plusSeconds(refreshSeconds)));
    return issue("app", uid, sid, Timestamp.from(Instant.now().plusSeconds(refreshSeconds)));
  }

  @Transactional
  public Map<String, Object> social(
      String provider, String token, String challenge, String device, String inviteCode) {
    String subject = identity.verify(provider, token, challenge);
    // Serializes first sign-in for the same provider subject without trusting email as identity.
    byte[] scope = crypto.hmac("identity:" + provider + ":" + subject);
    db.update(
        "INSERT IGNORE INTO rate_limit_bucket(scope_key,window_start,count_value,expires_at)"
            + " VALUES(?,'2020-01-01',0,'2099-01-01')",
        scope);
    db.one(
        "SELECT id FROM rate_limit_bucket WHERE scope_key=? AND window_start='2020-01-01' FOR"
            + " UPDATE",
        scope);
    var rows =
        db.list(
            "SELECT user_id FROM external_identity WHERE provider=? AND subject=?",
            provider,
            subject);
    long uid;
    if (rows.isEmpty()) {
      uid = db.id("INSERT INTO app_user(nickname) VALUES('剧光新朋友')");
      db.update(
          "INSERT INTO external_identity(provider,subject,user_id) VALUES(?,?,?)",
          provider,
          subject,
          uid);
      commerce.register(uid, inviteCode);
    } else uid = db.number(rows.getFirst(), "user_id");
    check(
        db.exists("SELECT id FROM app_user WHERE id=? AND status='ACTIVE' FOR UPDATE", uid),
        403,
        "ACCOUNT_DISABLED",
        "账号暂不可用");
    var expiry = Timestamp.from(Instant.now().plusSeconds(refreshSeconds));
    long sid =
        db.id(
            "INSERT INTO app_session(user_id,device_id,expires_at) VALUES(?,?,?)",
            uid,
            device,
            expiry);
    return issue("app", uid, sid, expiry);
  }

  private Map<String, Object> issue(String realm, long uid, long sid, Timestamp expiry) {
    String refresh = crypto.token();
    db.update(
        "INSERT INTO session_refresh_token(realm,session_id,token_hash,expires_at) VALUES(?,?,?,?)",
        realm,
        sid,
        crypto.hash(refresh),
        expiry);
    Instant now = Instant.now();
    var claims =
        JwtClaimsSet.builder()
            .issuer("juguang-local")
            .subject("" + uid)
            .audience(List.of(realm))
            .issuedAt(now)
            .expiresAt(now.plusSeconds(accessSeconds))
            .claim("sid", "" + sid)
            .claim("type", "access-v2")
            .claim("jti", crypto.token())
            .build();
    String token =
        encoder
            .encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims))
            .getTokenValue();
    Object user =
        realm.equals("app")
            ? profile(uid)
            : map(
                "id",
                "" + uid,
                "username",
                db.one("SELECT username FROM admin_user WHERE id=?", uid).get("username"),
                "permissions",
                permissions(uid));
    return map(
        "accessToken",
        token,
        "refreshToken",
        refresh,
        "expiresIn",
        accessSeconds,
        "refreshExpiresIn",
        Math.max(0, Duration.between(now, expiry.toInstant()).getSeconds()),
        "refreshExpiresAt",
        expiry.toInstant().toString(),
        "tokenType",
        "Bearer",
        "user",
        user);
  }

  @Transactional(noRollbackFor = Failure.class)
  public Map<String, Object> refresh(String token) {
    return rotate(token, "app");
  }

  @Transactional(noRollbackFor = Failure.class)
  public Map<String, Object> adminRefresh(String token) {
    return rotate(token, "admin");
  }

  private Map<String, Object> rotate(String token, String realm) {
    var rows =
        db.list(
            "SELECT * FROM session_refresh_token WHERE token_hash=? AND realm=? FOR UPDATE",
            crypto.hash(token),
            realm);
    check(!rows.isEmpty(), 401, "AUTH_EXPIRED", "刷新令牌无效");
    var row = rows.getFirst();
    long sid = db.number(row, "session_id");
    if (row.get("used_at") != null) {
      revoke(realm, sid);
      throw new Failure(401, "AUTH_EXPIRED", "刷新令牌已使用，请重新登录");
    }
    check(
        ((Timestamp) row.get("expires_at")).toInstant().isAfter(Instant.now()),
        401,
        "AUTH_EXPIRED",
        "刷新令牌已过期");
    var session = activeSession(realm, sid, true);
    db.update(
        "UPDATE session_refresh_token SET used_at=UTC_TIMESTAMP(3) WHERE id=?", row.get("id"));
    var nextExpiry = Timestamp.from(Instant.now().plusSeconds(refreshSeconds));
    db.update("UPDATE " + realm + "_session SET expires_at=? WHERE id=?", nextExpiry, sid);
    return issue(
        realm, db.number(session, realm.equals("app") ? "user_id" : "admin_id"), sid, nextExpiry);
  }

  public Map<String, Object> profile(long uid) {
    var u = db.one("SELECT * FROM app_user WHERE id=?", uid);
    return map(
        "id",
        "" + uid,
        "nickname",
        u.get("nickname"),
        "historyEpoch",
        u.get("history_epoch").toString(),
        "personalizedRecommendations",
        u.get("personalized_recommendations"),
        "optionalAnalytics",
        u.get("optional_analytics"));
  }

  public void logout(HttpServletRequest req) {
    long uid = user(req, true);
    var jwt = decoder.decode(req.getHeader("Authorization").substring(7));
    db.update(
        "UPDATE app_session SET revoked_at=UTC_TIMESTAMP(3) WHERE id=? AND user_id=?",
        jwt.getClaimAsString("sid"),
        uid);
  }

  @Transactional(noRollbackFor = Failure.class)
  public Map<String, Object> adminLogin(
      String username, String password, String ip, HttpServletResponse response) {
    rate("admin-login:" + ip, 60, 10);
    var list = db.list("SELECT * FROM admin_user WHERE username=? AND status='ACTIVE'", username);
    check(
        !list.isEmpty()
            && passwords.matches(password, list.getFirst().get("password_hash").toString()),
        401,
        "INVALID_CREDENTIALS",
        "账号或密码错误");
    check("true".equals(System.getenv("DRAMA_LOCAL_MODE")), 503, "MFA_REQUIRED", "此开发版本未开放生产后台登录");
    long id = db.number(list.getFirst(), "id");
    long sid =
        db.id(
            "INSERT INTO admin_session(admin_id,token_hash,csrf_hash,expires_at) VALUES(?,?,?,?)",
            id,
            crypto.hash(crypto.token()),
            crypto.hash(crypto.token()),
            Timestamp.from(Instant.now().plusSeconds(refreshSeconds)));
    response.setHeader("Cache-Control", "no-store");
    return issue("admin", id, sid, Timestamp.from(Instant.now().plusSeconds(refreshSeconds)));
  }
}
