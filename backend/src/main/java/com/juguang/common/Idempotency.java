package com.juguang.common;

import static com.juguang.common.Failure.check;

import com.juguang.auth.Crypto;
import java.util.function.Supplier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class Idempotency {
  final Db db;
  final Crypto crypto;
  final TransactionTemplate tx;

  public Idempotency(
      Db d, Crypto c, org.springframework.transaction.PlatformTransactionManager manager) {
    db = d;
    crypto = c;
    tx = new TransactionTemplate(manager);
  }

  public Object run(String scope, String route, String key, Object body, Supplier<Object> action) {
    check(
        key != null && !key.isBlank() && key.length() <= 96,
        400,
        "IDEMPOTENCY_KEY_REQUIRED",
        "请求缺少幂等键");
    return tx.execute(
        status -> {
          db.update(
              "DELETE FROM api_idempotency WHERE actor_scope=? AND route=? AND idempotency_key=?"
                  + " AND expires_at<UTC_TIMESTAMP(3)",
              scope,
              route,
              key);
          byte[] hash = crypto.hash(db.json(body));
          db.update(
              "INSERT IGNORE INTO"
                  + " api_idempotency(actor_scope,route,idempotency_key,request_hash,status,expires_at)"
                  + " VALUES(?,?,?,?,'RUNNING',DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 DAY))",
              scope,
              route,
              key,
              hash);
          var row =
              db.one(
                  "SELECT * FROM api_idempotency WHERE actor_scope=? AND route=? AND"
                      + " idempotency_key=? FOR UPDATE",
                  scope,
                  route,
                  key);
          check(
              java.security.MessageDigest.isEqual(hash, (byte[]) row.get("request_hash")),
              409,
              "IDEMPOTENCY_CONFLICT",
              "相同幂等键不能用于不同请求");
          if ("COMPLETED".equals(row.get("status"))) return db.parse(row.get("response_body"));
          Object result = action.get();
          db.update(
              "UPDATE api_idempotency SET status='COMPLETED',response_status=200,response_body=?"
                  + " WHERE id=?",
              db.json(result),
              row.get("id"));
          return result;
        });
  }
}
