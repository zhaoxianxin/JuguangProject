package com.juguang.auth;

import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.*;
import org.springframework.stereotype.Component;

@Component
public class Crypto {
  private final byte[] key;
  private final SecureRandom random = new SecureRandom();

  public Crypto() {
    String k = System.getenv("DRAMA_SECRET");
    if (k == null || k.length() < 40)
      throw new IllegalStateException("DRAMA_SECRET must contain at least 40 characters");
    key = Base64.getDecoder().decode(k);
  }

  public String token() {
    byte[] b = new byte[32];
    random.nextBytes(b);
    return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
  }

  public byte[] hashBytes(byte[] b) {
    try {
      return MessageDigest.getInstance("SHA-256").digest(b);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  public byte[] hash(String s) {
    try {
      return MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  public byte[] hmac(String s) {
    try {
      var mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(key, "HmacSHA256"));
      return mac.doFinal(s.getBytes(StandardCharsets.UTF_8));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  public String sign(String s) {
    return Base64.getUrlEncoder().withoutPadding().encodeToString(hmac(s));
  }

  public boolean matches(String text, String signature) {
    return MessageDigest.isEqual(
        sign(text).getBytes(StandardCharsets.UTF_8), signature.getBytes(StandardCharsets.UTF_8));
  }

  public byte[] encrypt(String s) {
    try {
      byte[] nonce = new byte[12];
      random.nextBytes(nonce);
      var c = Cipher.getInstance("AES/GCM/NoPadding");
      c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
      byte[] cipher = c.doFinal(s.getBytes(StandardCharsets.UTF_8));
      byte[] out = new byte[12 + cipher.length];
      System.arraycopy(nonce, 0, out, 0, 12);
      System.arraycopy(cipher, 0, out, 12, cipher.length);
      return out;
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  public String decrypt(byte[] encrypted) {
    try {
      var c=Cipher.getInstance("AES/GCM/NoPadding");
      c.init(Cipher.DECRYPT_MODE,new SecretKeySpec(key,"AES"),new GCMParameterSpec(128,Arrays.copyOf(encrypted,12)));
      return new String(c.doFinal(Arrays.copyOfRange(encrypted,12,encrypted.length)),StandardCharsets.UTF_8);
    } catch(Exception e){throw new IllegalStateException("Unable to decrypt stored proof",e);}
  }

  public byte[] key() {
    return key.clone();
  }
}
