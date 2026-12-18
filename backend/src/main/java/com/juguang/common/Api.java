package com.juguang.common;

import jakarta.servlet.http.*;
import java.util.*;
import org.springframework.http.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice
public class Api {
  public static Map<String, Object> ok(Object data) {
    return Db.map(
        "code",
        "OK",
        "message",
        "success",
        "data",
        data,
        "requestId",
        UUID.randomUUID().toString());
  }

  @ExceptionHandler(Failure.class)
  ResponseEntity<?> failure(Failure e) {
    var b = ResponseEntity.status(e.status);
    if (e.status == 429) b.header("Retry-After", "60");
    return b.body(
        Db.map(
            "code",
            e.code,
            "message",
            e.getMessage(),
            "data",
            null,
            "requestId",
            UUID.randomUUID().toString()));
  }

  @ExceptionHandler({
    java.time.format.DateTimeParseException.class,
    MethodArgumentNotValidException.class,
    org.springframework.validation.BindException.class,
    org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class,
    org.springframework.http.converter.HttpMessageNotReadableException.class,
    org.springframework.web.bind.MissingRequestHeaderException.class,
    org.springframework.web.bind.MissingServletRequestParameterException.class
  })
  ResponseEntity<?> invalid(Exception e) {
    return failure(new Failure(400, "INVALID_ARGUMENT", "请检查必填字段、格式和取值范围"));
  }

  @ExceptionHandler(org.springframework.dao.DuplicateKeyException.class)
  ResponseEntity<?> duplicate(Exception e) {
    return failure(new Failure(409, "CONFLICT", "记录已存在，请刷新后重试"));
  }

  @ExceptionHandler(Exception.class)
  ResponseEntity<?> unknown(Exception e) {
    org.slf4j.LoggerFactory.getLogger(Api.class)
        .error("Unhandled request failure: {}", e.getClass().getSimpleName());
    return failure(new Failure(500, "INTERNAL_ERROR", "服务暂时不可用，请稍后重试"));
  }
}
