package com.juguang.admin;

import static com.juguang.common.Failure.check;
import com.juguang.common.Db;
import com.juguang.common.Failure;
import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.*;

/** Parses only our bounded, content-addressed archive format; never extracts entry paths. */
public final class PackageArchive {
  public static final long MAX_ARCHIVE=100L*1024*1024, MAX_TOTAL=300L*1024*1024, MAX_FILE=64L*1024*1024;
  public record Result(String name,int formatVersion,int schemaVersion,String runtime,String notes,Map<String,Object> platforms,
      Map<String,Object> expoConfig,Set<String> hashes,long unpackedBytes) {}
  @SuppressWarnings("unchecked")
  static Map<String,Object> object(Object value) {
    check(value instanceof Map,422,"INVALID_APP_PACKAGE","更新包结构不合法");
    return (Map<String,Object>)value;
  }
  static String text(Object value,int max) {
    check(value instanceof String && ((String)value).length()<=max,422,"INVALID_APP_PACKAGE","更新包字段不合法");
    return (String)value;
  }
  public static void versionName(String value) {
    check(value!=null && value.matches("[0-9A-Za-z][0-9A-Za-z._+\\-]{0,63}"),400,"INVALID_ARGUMENT","版本号需为 1—64 位字母、数字、点、加号或连字符");
  }
  static int integer(Object value,int min,int max,String message) {
    check(value instanceof Number,422,"INVALID_APP_PACKAGE",message);
    Number n=(Number)value;long number=n.longValue();
    check(n.doubleValue()==number && number>=min && number<=max,422,"INVALID_APP_PACKAGE",message);return (int)number;
  }
  static void releaseVersion(String name) {
    check(name.matches("(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)"),422,"INVALID_APP_PACKAGE","versionName 必须为三段数字，例如 1.0.1");
  }
  static Map<String,Object> descriptor(Object value,boolean launch,Map<String,String> expected,Set<String> keys) {
    var x=object(value);String sha=text(x.get("sha256"),64),key=text(x.get("key"),32);
    String ext=text(x.get("fileExtension"),14),mime=text(x.get("contentType"),100);
    check(sha.matches("[a-f0-9]{64}") && key.matches("[a-f0-9]{32}") && ext.matches("\\.[A-Za-z0-9]{1,12}")
      && mime.matches("[A-Za-z0-9.+-]+/[A-Za-z0-9.+-]+") && (!launch || mime.equals("application/javascript")),
      422,"INVALID_APP_PACKAGE","更新资源描述不合法");
    check(keys.add(key),422,"INVALID_APP_PACKAGE","平台内存在重复资源键");
    String existing=expected.putIfAbsent(sha,key);
    check(existing==null || existing.equals(key),422,"INVALID_APP_PACKAGE","资源校验键不一致");
    return Db.map("sha256",sha,"key",key,"fileExtension",ext,"contentType",mime);
  }
  public static Result read(Path archive,Path assetRoot,Db db) {
    try(var zip=new ZipFile(archive.toFile())) {
      var names=new HashSet<String>();long declared=0;int count=0;
      for(var entry:Collections.list(zip.entries())) {
        check(++count<=2002 && names.add(entry.getName()),422,"INVALID_APP_PACKAGE","更新包文件过多或存在重复文件");
        check(entry.getName().equals("package.json") || entry.getName().equals("files/") || entry.getName().matches("files/[a-f0-9]{64}"),
          422,"INVALID_APP_PACKAGE","更新包包含不允许的文件路径");
        check(entry.getSize()>=0 && entry.getSize()<=MAX_FILE,422,"INVALID_APP_PACKAGE","单个资源过大");
        declared+=entry.getSize();check(declared<=MAX_TOTAL,422,"INVALID_APP_PACKAGE","更新包解压后过大");
      }
      var metadata=zip.getEntry("package.json");check(metadata!=null && metadata.getSize()<=1048576,422,"INVALID_APP_PACKAGE","缺少有效 package.json，请使用项目打包脚本");
      Map<String,Object> root;
      try(var in=zip.getInputStream(metadata)) {
        byte[] bytes=in.readNBytes(1048577);check(bytes.length<=1048576,422,"INVALID_APP_PACKAGE","包信息过大");
        root=object(db.parse(new String(bytes,java.nio.charset.StandardCharsets.UTF_8)));
      }
      boolean legacy=!root.containsKey("schemaVersion");
      int schema=legacy?0:integer(root.get("schemaVersion"),1,1,"仅支持 RN 包结构 schemaVersion=1");
      int build=integer(root.get("formatVersion"),1,legacy?1:2100000000,legacy?"旧包格式仅支持 formatVersion=1":"formatVersion（build 号）需为有效正整数");
      String name=text(root.get("versionName"),64),runtime=text(root.get("runtimeVersion"),100),notes=text(root.getOrDefault("notes",""),4000);
      versionName(name);if(!legacy)releaseVersion(name);check(runtime.matches("[A-Za-z0-9._-]{1,100}"),422,"INVALID_APP_PACKAGE","原生运行时版本不合法");
      var input=object(root.get("platforms"));check(!input.isEmpty() && input.size()<=2,422,"INVALID_APP_PACKAGE","请选择 iOS 或 Android 更新产物");
      var expected=new LinkedHashMap<String,String>();var platforms=new TreeMap<String,Object>();
      for(var entry:input.entrySet()) {
        check(List.of("ios","android").contains(entry.getKey()),422,"INVALID_APP_PACKAGE","平台不合法");
        var body=object(entry.getValue());var keys=new HashSet<String>();
        var launch=descriptor(body.get("launchAsset"),true,expected,keys);
        check(body.get("assets") instanceof List,422,"INVALID_APP_PACKAGE","资源列表不合法");
        var assets=(List<?>)body.get("assets");check(assets.size()<=1998,422,"INVALID_APP_PACKAGE","更新资源过多");
        platforms.put(entry.getKey(),Db.map("launchAsset",launch,"assets",assets.stream().map(x->descriptor(x,false,expected,keys)).toList()));
      }
      var config=object(root.getOrDefault("expoConfig",Map.of()));var publicConfig=new LinkedHashMap<String,Object>();
      for(String field:List.of("name","slug","version","scheme","orientation","userInterfaceStyle","ios","android","web","extra","sdkVersion"))
        if(config.containsKey(field))publicConfig.put(field,config.get(field));
      publicConfig.put("runtimeVersion",runtime);
      if(!legacy) {
        check(name.equals(config.get("version")),422,"PACKAGE_VERSION_MISMATCH","RN 配置中的 version 与 versionName 不一致");
        if(platforms.containsKey("ios"))check(String.valueOf(build).equals(object(config.get("ios")).get("buildNumber")),422,"PACKAGE_VERSION_MISMATCH","iOS buildNumber 与 formatVersion 不一致");
        if(platforms.containsKey("android"))check(integer(object(config.get("android")).get("versionCode"),1,2100000000,"Android versionCode 不合法")==build,422,"PACKAGE_VERSION_MISMATCH","Android versionCode 与 formatVersion 不一致");
      }
      check(names.stream().filter(x->x.startsWith("files/")&&!x.equals("files/")).count()==expected.size(),422,"INVALID_APP_PACKAGE","包内资源与清单不一致");
      Files.createDirectories(assetRoot);long actual=0;
      for(var item:expected.entrySet()) {
        var entry=zip.getEntry("files/"+item.getKey());check(entry!=null && !entry.isDirectory(),422,"INVALID_APP_PACKAGE","更新资源缺失");
        Path temp=Files.createTempFile(assetRoot,"incoming-",".tmp");
        try {
          var sha=MessageDigest.getInstance("SHA-256");var md5=MessageDigest.getInstance("MD5");long size=0;
          try(var in=zip.getInputStream(entry);var out=Files.newOutputStream(temp)) {
            byte[] bytes=new byte[65536];int read;
            while((read=in.read(bytes))!=-1){size+=read;actual+=read;check(size<=MAX_FILE && actual<=MAX_TOTAL,422,"INVALID_APP_PACKAGE","资源解压大小超过限制");sha.update(bytes,0,read);md5.update(bytes,0,read);out.write(bytes,0,read);}
          }
          check(HexFormat.of().formatHex(sha.digest()).equals(item.getKey()) && HexFormat.of().formatHex(md5.digest()).equals(item.getValue()),422,"CHECKSUM_MISMATCH","资源完整性校验失败");
          Files.move(temp,assetRoot.resolve(item.getKey()),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        } finally {Files.deleteIfExists(temp);}
      }
      return new Result(name,build,schema,runtime,notes,platforms,publicConfig,Set.copyOf(expected.keySet()),actual);
    } catch(Failure e){throw e;}
    catch(Exception e){throw new Failure(422,"INVALID_APP_PACKAGE","更新包无法解析或内容已损坏");}
  }
}
