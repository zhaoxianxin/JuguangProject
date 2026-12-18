package com.juguang.common;

import java.sql.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
public class Db {
  public final JdbcTemplate jdbc;
  public final ObjectMapper mapper;

  public Db(JdbcTemplate j, ObjectMapper m) {
    jdbc = j;
    mapper = m;
  }

  public Map<String, Object> one(String sql, Object... args) {
    var rows = list(sql, args);
    if (rows.isEmpty()) throw new Failure(404, "NOT_FOUND", "记录不存在或不可见");
    return rows.getFirst();
  }

  public List<Map<String, Object>> list(String sql, Object... args) {
    var rows = jdbc.queryForList(sql, args);
    for (var row : rows)
      row.replaceAll(
          (key, value) ->
              value instanceof java.time.LocalDateTime t
                  ? java.sql.Timestamp.from(t.toInstant(java.time.ZoneOffset.UTC))
                  : value);
    return rows;
  }

  public long id(String sql, Object... args) {
    var key = new GeneratedKeyHolder();
    jdbc.update(
        c -> {
          var s = c.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS);
          for (int i = 0; i < args.length; i++) s.setObject(i + 1, args[i]);
          return s;
        },
        key);
    return Objects.requireNonNull(key.getKey()).longValue();
  }

  public int update(String sql, Object... args) {
    return jdbc.update(sql, args);
  }

  public long number(Map<String, Object> row, String key) {
    return ((Number) row.get(key)).longValue();
  }

  public boolean exists(String sql, Object... args) {
    return !list(sql, args).isEmpty();
  }

  public String json(Object value) {
    return mapper.writeValueAsString(value);
  }

  public Object parse(Object value) {
    return value == null ? null : mapper.readValue(value.toString(), Object.class);
  }

  public static Map<String, Object> map(Object... pairs) {
    Map<String, Object> m = new LinkedHashMap<>();
    for (int i = 0; i < pairs.length; i += 2) m.put(pairs[i].toString(), pairs[i + 1]);
    return m;
  }
}
