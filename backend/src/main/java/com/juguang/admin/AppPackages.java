package com.juguang.admin;

import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;
import com.juguang.common.*;
import com.juguang.catalog.Catalog;
import com.juguang.media.Media;
import java.nio.file.*;
import java.sql.Timestamp;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AppPackages {
  final Db db;final Media media;final Catalog catalog;
  public AppPackages(Db db,Media media,Catalog catalog){this.db=db;this.media=media;this.catalog=catalog;}
  @Transactional
  public Object upload(long actor,Path zip,String sha,long bytes) throws Exception {
    var previous=db.list("SELECT id,deleted_at FROM app_package WHERE created_by=? AND archive_sha256=? FOR UPDATE",actor,HexFormat.of().parseHex(sha));
    if(!previous.isEmpty()){
      check(previous.getFirst().get("deleted_at")==null,409,"PACKAGE_DELETED","此包已删除，请重新导出新版本");
      return map("id",previous.getFirst().get("id").toString(),"duplicate",true);
    }
    var x=PackageArchive.read(zip,media.path("mobile-update-assets"),db);
    String platforms=String.join(",",x.platforms().keySet());
    check(!db.exists("SELECT id FROM app_package WHERE runtime_version=? AND platform_key=? AND version_name=? AND format_version=?",x.runtime(),platforms,x.name(),x.formatVersion()),409,"PACKAGE_VERSION_EXISTS","相同平台与运行时的版本号和 build 号已存在，请使用新版本");
    String key="app-package-archives/"+sha+".zip";Path file=media.path(key);Files.createDirectories(file.getParent());
    Path temp=Files.createTempFile(file.getParent(),"archive-",".tmp");
    try{Files.copy(zip,temp,StandardCopyOption.REPLACE_EXISTING);Files.move(temp,file,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);}finally{Files.deleteIfExists(temp);}
    long id=db.id("INSERT INTO app_package(version_name,format_version,schema_version,runtime_version,platform_key,notes,archive_key,archive_sha256,archive_bytes,unpacked_bytes,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)",x.name(),x.formatVersion(),x.schemaVersion(),x.runtime(),platforms,x.notes(),key,HexFormat.of().parseHex(sha),bytes,x.unpackedBytes(),actor);
    for(var p:x.platforms().entrySet())db.update("INSERT INTO app_package_platform(package_id,platform,update_id,descriptor) VALUES(?,?,?,?)",id,p.getKey(),UUID.randomUUID().toString(),db.json(map("content",p.getValue(),"expoConfig",x.expoConfig())));
    for(String hash:x.hashes())db.update("INSERT INTO app_package_asset(package_id,sha256) VALUES(?,?)",id,HexFormat.of().parseHex(hash));
    catalog.audit(actor,"app-package.upload","app_package",id,map("versionName",x.name(),"formatVersion",x.formatVersion(),"schemaVersion",x.schemaVersion(),"platforms",platforms,"sha256",sha));
    return map("id",""+id,"duplicate",false);
  }
  static Object instant(Object value){return value==null?null:((Timestamp)value).toInstant().toString();}
  Map<String,Object> card(Map<String,Object> row){
    return map("id",row.get("id").toString(),"versionName",row.get("version_name"),"formatVersion",row.get("format_version"),"schemaVersion",row.get("schema_version"),"displayVersion",row.get("version_name")+"("+row.get("format_version")+")","runtimeVersion",row.get("runtime_version"),
      "platforms",row.get("platform_key").toString().split(","),"notes",row.get("notes"),"status",row.get("status"),"version",row.get("version"),
      "createdBy",row.get("created_by").toString(),"submittedBy",row.get("submitted_by")==null?null:row.get("submitted_by").toString(),"creator",row.get("creator"),"reviewer",row.get("reviewer"),"reviewNote",row.get("review_note"),
      "archiveBytes",row.get("archive_bytes"),"unpackedBytes",row.get("unpacked_bytes"),"sha256",HexFormat.of().formatHex((byte[])row.get("archive_sha256")),
      "createdAt",instant(row.get("created_at")),"submittedAt",instant(row.get("submitted_at")),"publishedAt",instant(row.get("published_at")),"offlineAt",instant(row.get("offline_at")));
  }
  static final String SELECT="SELECT p.*,a.username creator,r.username reviewer FROM app_package p JOIN admin_user a ON a.id=p.created_by LEFT JOIN admin_user r ON r.id=p.reviewer_id ";
  @Transactional(readOnly=true)
  public Object list(String status,AdminPage.Query paging){
    check(status==null || List.of("DRAFT","SUBMITTED","REJECTED","PUBLISHED","OFFLINE").contains(status),400,"INVALID_ARGUMENT","状态不合法");
    String where=" WHERE p.deleted_at IS NULL"+(status==null?"":" AND p.status=?");
    Object[] args=status==null?new Object[0]:new Object[]{status};
    return AdminPage.query(db,paging,SELECT+where+" ORDER BY p.id DESC","SELECT COUNT(*) n FROM app_package p"+where,200,rows->rows.stream().map(this::card).toList(),args);
  }
  public Map<String,Object> detail(long id){
    var result=card(db.one(SELECT+"WHERE p.id=? AND p.deleted_at IS NULL",id));
    result.put("files",db.list("SELECT platform,descriptor FROM app_package_platform WHERE package_id=? ORDER BY platform",id).stream().map(x->{
      var value=PackageArchive.object(db.parse(x.get("descriptor")));return map("platform",x.get("platform"),"content",value.get("content"));
    }).toList());return result;
  }
  Map<String,Object> lock(long id,long version){
    var row=db.one("SELECT * FROM app_package WHERE id=? AND deleted_at IS NULL FOR UPDATE",id);
    check(db.number(row,"version")==version,409,"REVISION_CONFLICT","更新包已发生变化，请刷新后重试");return row;
  }
  void editable(Map<String,Object> row){
    check(List.of("DRAFT","REJECTED").contains(row.get("status")),409,"PACKAGE_NOT_EDITABLE","仅草稿或已驳回的包可修改或提交审核");
  }
  @Transactional
  public void edit(long id,long version,String name,String notes,long actor){
    var row=lock(id,version);editable(row);
    check(Objects.equals(name,row.get("version_name")),400,"IMMUTABLE_PACKAGE_VERSION","版本信息从 RN 包中解析，不可修改；请重新打包上传");
    check(notes!=null && notes.length()<=4000,400,"INVALID_ARGUMENT","更新说明不可超过 4000 字");
    db.update("UPDATE app_package SET notes=?,version=version+1 WHERE id=?",notes,id);
    catalog.audit(actor,"app-package.edit","app_package",id,map("versionName",name));
  }
  @Transactional
  public void delete(long id,long version,long actor){
    var row=lock(id,version);
    check(!"PUBLISHED".equals(row.get("status")),409,"PACKAGE_NOT_DELETABLE","已上架的包不可删除，请先下架");
    db.update("UPDATE app_package SET deleted_at=UTC_TIMESTAMP(3),version=version+1 WHERE id=?",id);
    catalog.audit(actor,"app-package.delete","app_package",id,map("previousStatus",row.get("status")));
  }
  @Transactional
  public void submit(long id,long version,long actor){
    var row=lock(id,version);editable(row);
    db.update("UPDATE app_package SET status='SUBMITTED',submitted_by=?,submitted_at=UTC_TIMESTAMP(3),reviewer_id=NULL,review_note='',version=version+1 WHERE id=?",actor,id);
    catalog.audit(actor,"app-package.submit","app_package",id,map());
  }
  @Transactional
  public void review(long id,long version,boolean approved,String note,long actor){
    var row=lock(id,version);
    check("SUBMITTED".equals(row.get("status")),409,"PACKAGE_NOT_SUBMITTED","更新包不在待审核状态");
    check(db.number(row,"created_by")!=actor && db.number(row,"submitted_by")!=actor,403,"SELF_REVIEW_FORBIDDEN","不能审核自己上传或提交的包");
    check(note!=null && note.length()<=1000 && (approved || note.strip().length()>=2),400,"INVALID_ARGUMENT","驳回时请填写原因（2—1000 字）");
    db.update("UPDATE app_package SET status=?,reviewer_id=?,review_note=?,reviewed_at=UTC_TIMESTAMP(3),published_at="+(approved?"UTC_TIMESTAMP(3)":"NULL")+",version=version+1 WHERE id=?",approved?"PUBLISHED":"REJECTED",actor,note.strip(),id);
    catalog.audit(actor,approved?"app-package.approve":"app-package.reject","app_package",id,map("note",note));
  }
  @Transactional
  public void offline(long id,long version,String note,long actor){
    var row=lock(id,version);check("PUBLISHED".equals(row.get("status")),409,"PACKAGE_NOT_PUBLISHED","仅已上架的包可下架");
    check(note!=null && note.strip().length()>=2 && note.length()<=1000,400,"INVALID_ARGUMENT","请填写下架原因（2—1000 字）");
    db.update("UPDATE app_package SET status='OFFLINE',offline_at=UTC_TIMESTAMP(3),review_note=?,version=version+1 WHERE id=?",note.strip(),id);
    catalog.audit(actor,"app-package.offline","app_package",id,map("note",note));
  }
}
