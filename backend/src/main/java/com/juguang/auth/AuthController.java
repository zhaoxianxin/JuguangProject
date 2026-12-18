package com.juguang.auth;

import static com.juguang.common.Api.ok;

import com.juguang.common.*;
import jakarta.servlet.http.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.web.bind.annotation.*;

@RestController
public class AuthController {
  final Auth auth;
  final Db db;

  public AuthController(Auth a, Db d) {
    auth = a;
    db = d;
  }

  public record Sms(
      @Pattern(regexp = "1[3-9][0-9]{9}") @NotBlank String phone,
      @NotBlank @Size(max = 128) String deviceId,
      @Pattern(regexp = "LOGIN") @NotBlank String purpose) {}

  public record Login(
      @Positive long challengeId,
      @Pattern(regexp = "[0-9]{6}") @NotBlank String code,
      @Pattern(regexp = "1[3-9][0-9]{9}") @NotBlank String phone,
      @NotBlank @Size(max = 128) String deviceId, @Size(max=32) String inviteCode) {}

  public record Refresh(@NotBlank @Size(max = 512) String refreshToken) {}

  public record AdminLogin(
      @NotBlank @Size(max = 64) String username, @NotBlank @Size(max = 128) String password) {}

  public record Preferences(boolean personalizedRecommendations, boolean optionalAnalytics) {}

  @PostMapping("/api/v1/auth/sms/challenges")
  Object sms(@Valid @RequestBody Sms r, HttpServletRequest q) {
    return ok(auth.challenge(r.phone, r.deviceId, q.getRemoteAddr()));
  }

  @PostMapping("/api/v1/auth/sms/login")
  Object login(@Valid @RequestBody Login r) {
    return ok(auth.login(r.challengeId, r.code, r.phone, r.deviceId, r.inviteCode));
  }

  public record Social(@NotBlank @Pattern(regexp="APPLE|GOOGLE") String provider,
      @NotBlank @Size(max=16384) String identityToken,@Size(max=36) String challengeId,
      @NotBlank @Size(max=128) String deviceId, @Size(max=32) String inviteCode) {}

  @GetMapping("/api/v1/auth/providers")
  Object providers(){return ok(Db.map("apple",true,"googleWebClientId",System.getenv().getOrDefault("DRAMA_GOOGLE_WEB_CLIENT_ID","")));}

  @PostMapping("/api/v1/auth/apple/challenge")
  Object appleChallenge(HttpServletRequest q){auth.rate("apple-challenge:"+q.getRemoteAddr(),60,30);return ok(auth.identity.challenge());}

  @PostMapping("/api/v1/auth/social")
  Object social(@Valid @RequestBody Social s,HttpServletRequest q){
    auth.rate("social-login:"+q.getRemoteAddr(),60,30);
    return ok(auth.social(s.provider(),s.identityToken(),s.challengeId(),s.deviceId(),s.inviteCode()));
  }

  @PostMapping("/api/v1/auth/refresh")
  Object refresh(@Valid @RequestBody Refresh r) {
    return ok(auth.refresh(r.refreshToken));
  }

  @PostMapping("/api/v1/auth/logout")
  @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
  void logout(HttpServletRequest q) {
    auth.logout(q);
  }

  @GetMapping("/api/v1/me")
  Object me(HttpServletRequest q) {
    return ok(auth.profile(auth.user(q, true)));
  }

  public record Profile(@NotBlank @Size(max = 64) String nickname) {}

  @PatchMapping("/api/v1/me")
  Object profile(@Valid @RequestBody Profile p, HttpServletRequest q) {
    long uid = auth.user(q, true);
    db.update("UPDATE app_user SET nickname=?,version=version+1 WHERE id=? AND status='ACTIVE'", p.nickname, uid);
    return ok(auth.profile(uid));
  }

  @GetMapping("/api/v1/me/preferences")
  Object preferences(HttpServletRequest q) {
    return me(q);
  }

  @PatchMapping("/api/v1/me/preferences")
  Object preferences(@RequestBody Preferences p, HttpServletRequest q) {
    long uid = auth.user(q, true);
    db.update(
        "UPDATE app_user SET personalized_recommendations=?,optional_analytics=? WHERE id=?",
        p.personalizedRecommendations,
        p.optionalAnalytics,
        uid);
    return ok(auth.profile(uid));
  }

  @PostMapping("/admin/v1/session")
  Object admin(@Valid @RequestBody AdminLogin r, HttpServletRequest q, HttpServletResponse s) {
    return ok(auth.adminLogin(r.username, r.password, q.getRemoteAddr(), s));
  }

  @GetMapping("/admin/v1/me")
  Object adminMe(HttpServletRequest q, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    long id = auth.admin(q, null);
    return ok(
        Db.map(
            "id",
            "" + id,
            "username",
            db.one("SELECT username FROM admin_user WHERE id=?", id).get("username"),
            "permissions",
            auth.permissions(id)));
  }

  @PostMapping("/admin/v1/session/refresh")
  Object adminRefresh(@Valid @RequestBody Refresh body, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return ok(auth.adminRefresh(body.refreshToken));
  }

  @DeleteMapping("/admin/v1/session")
  @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
  void adminLogout(HttpServletRequest q) { auth.adminLogout(q); }
}
