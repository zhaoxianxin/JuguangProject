package com.juguang.common;

import java.util.*;
import java.util.function.Function;

/** Opt-in pagination preserves legacy array responses used by existing API clients. */
public final class AdminPage {
  private AdminPage() {}
  public record Query(Integer page,Integer pageSize) {
    void validate() {
      Failure.check(page==null || page>=1,400,"INVALID_PAGE","页码必须大于零");
      Failure.check(pageSize==null || (pageSize>=1 && pageSize<=100),400,"INVALID_PAGE_SIZE","每页条数需在 1—100 之间");
    }
    boolean requested(){return page!=null || pageSize!=null;}
    int number(){return page==null?1:page;}
    int size(){return pageSize==null?10:pageSize;}
  }
  public static Object query(Db db,Query q,String sql,String countSql,int legacyLimit,
      Function<List<Map<String,Object>>,?> mapper,Object... args) {
    if(q!=null)q.validate();
    if(q==null || !q.requested())return mapper.apply(db.list(sql+(legacyLimit>0?" LIMIT "+legacyLimit:""),args));
    long total=db.number(db.one(countSql,args),"n");int size=q.size();
    int pages=(int)Math.min(Integer.MAX_VALUE,Math.max(1,total==0?1:(total-1)/size+1));
    int page=Math.min(q.number(),pages);Object[] values=Arrays.copyOf(args,args.length+2);
    values[args.length]=size;values[args.length+1]=(long)(page-1)*size;
    Object items=mapper.apply(db.list(sql+" LIMIT ? OFFSET ?",values));
    return Db.map("items",items,"page",page,"pageSize",size,"total",total,"totalPages",pages);
  }
}
