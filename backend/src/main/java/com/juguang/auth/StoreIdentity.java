package com.juguang.auth;

import com.juguang.commerce.StoreConfig;
import com.juguang.common.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.security.oauth2.core.*;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Service;
import static com.juguang.common.Failure.check;

@Service
public class StoreIdentity {
  final Db db; final Crypto crypto; final StoreConfig config;
  final NimbusJwtDecoder apple=NimbusJwtDecoder.withJwkSetUri("https://appleid.apple.com/auth/keys").build();
  final NimbusJwtDecoder google=NimbusJwtDecoder.withJwkSetUri("https://www.googleapis.com/oauth2/v3/certs").build();
  public StoreIdentity(Db d,Crypto c,StoreConfig s){db=d;crypto=c;config=s;
    apple.setJwtValidator(JwtValidators.createDefaultWithIssuer("https://appleid.apple.com"));
    google.setJwtValidator(new DelegatingOAuth2TokenValidator<>(new JwtTimestampValidator(Duration.ofSeconds(30)),jwt->
      Set.of("accounts.google.com","https://accounts.google.com").contains(jwt.getClaimAsString("iss"))?OAuth2TokenValidatorResult.success():OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token"))));}
  public Object challenge(){
    String id=UUID.randomUUID().toString(),nonce=HexFormat.of().formatHex(crypto.hash(crypto.token()));
    db.update("INSERT INTO identity_challenge(id,nonce_hash,expires_at) VALUES(?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 5 MINUTE))",id,nonce);
    return Db.map("challengeId",id,"nonce",nonce);
  }
  public String verify(String provider,String token,String challengeId){
    try{
      check(token!=null&&token.length()<16384,400,"INVALID_IDENTITY","登录凭证不正确");
      Jwt jwt;
      if(provider.equals("APPLE")){
        jwt=apple.decode(token);
        check(jwt.getAudience().contains(config.bundle()),401,"INVALID_IDENTITY","苹果登录凭证不属于此应用");
        var c=db.one("SELECT * FROM identity_challenge WHERE id=? FOR UPDATE",challengeId);
        check(c.get("consumed_at")==null&&((Timestamp)c.get("expires_at")).toInstant().isAfter(Instant.now())&&c.get("nonce_hash").equals(jwt.getClaimAsString("nonce")),401,"INVALID_IDENTITY","登录验证已过期，请重新授权");
        db.update("UPDATE identity_challenge SET consumed_at=UTC_TIMESTAMP(3) WHERE id=?",challengeId);
      }else{
        check(provider.equals("GOOGLE"),400,"INVALID_IDENTITY","不支持此登录方式");
        String client=config.required("DRAMA_GOOGLE_WEB_CLIENT_ID");jwt=google.decode(token);
        check(jwt.getAudience().contains(client),401,"INVALID_IDENTITY","谷歌登录凭证不属于此应用");
      }
      check(jwt.getSubject()!=null&&!jwt.getSubject().isBlank()&&jwt.getSubject().length()<=255,401,"INVALID_IDENTITY","登录凭证缺少身份信息");
      return jwt.getSubject();
    }catch(Failure e){throw e;}catch(Exception e){throw new Failure(401,"INVALID_IDENTITY","商店登录验证失败，请重试");}
  }
}
