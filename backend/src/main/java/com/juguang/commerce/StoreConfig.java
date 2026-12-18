package com.juguang.commerce;

import java.nio.file.*;
import org.springframework.stereotype.Component;
import static com.juguang.common.Failure.check;

@Component
public class StoreConfig {
  public String value(String key, String fallback) { return System.getenv().getOrDefault(key, fallback); }
  public String required(String key) {
    String value=value(key, "");
    check(!value.isBlank(),503,"STORE_NOT_CONFIGURED","商店服务尚未配置："+key);return value;
  }
  public String file(String key) {
    try {return Files.readString(Path.of(required(key)));}
    catch(com.juguang.common.Failure e){throw e;}
    catch(Exception e){throw new com.juguang.common.Failure(503,"STORE_NOT_CONFIGURED","无法读取商店密钥文件："+key);}
  }
  public String bundle(){return value("DRAMA_APP_BUNDLE_ID","com.juguang.drama.app");}
  public String packageName(){return value("DRAMA_ANDROID_PACKAGE","com.juguang.drama.app");}
  boolean readable(String key){try{return Files.isReadable(Path.of(value(key,"")))&&!value(key,"").isBlank();}catch(Exception e){return false;}}
  public boolean ready(String platform){return platform.equals("APPLE")
    ? readable("DRAMA_APPLE_KEY_PATH") && (!"Production".equals(value("DRAMA_APPLE_ENVIRONMENT","Sandbox")) || value("DRAMA_APPLE_APP_ID","").matches("[1-9][0-9]*"))
      && !value("DRAMA_APPLE_KEY_ID","").isBlank() && !value("DRAMA_APPLE_ISSUER_ID","").isBlank()
    : readable("DRAMA_GOOGLE_SERVICE_ACCOUNT_PATH");}
}
