package com.juguang.common;

public class Failure extends RuntimeException {
  public final int status;
  public final String code;

  public Failure(int status, String code, String message) {
    super(message);
    this.status = status;
    this.code = code;
  }

  public static void check(boolean condition, int status, String code, String message) {
    if (!condition) throw new Failure(status, code, message);
  }
}
