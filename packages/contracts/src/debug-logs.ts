const sensitive =
  /inviteCode|ticket|pairingCode|token|authorization|cookie|password|secret|csrf|phone|contact|email|deviceid|proof|signedpayload|receipt|nonce/i;
export function safeLogText(value: string): string {
  return value
    .replace(/\/s\/[A-HJ-NP-Z2-9]{8}\b/g, "/s/[REDACTED]")
    .replace(/Bearer\s+[^\s"',}]+/gi, "Bearer [REDACTED]")
    .replace(
      /(["']?(?:accessToken|refreshToken|password|secret|csrf|phone|contact|email)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,}]+)/gi,
      '$1"[REDACTED]"',
    )
    .replace(/(["']?code["']?\s*[:=]\s*)["']?\d{4,8}["']?/gi, "$1[REDACTED]")
    .replace(/\b1[3-9]\d{9}\b/g, "[PHONE]")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "[REDACTED]");
}
export function safeLogValue(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  if (typeof value === "string") return safeLogText(value).slice(0, 2000);
  if (value === null || typeof value !== "object")
    return typeof value === "bigint" ? String(value) : value;
  if (depth > 6) return "[depth limit]";
  if (seen.has(value)) return "[circular]";
  seen.add(value);
  if (value instanceof Error)
    return {
      name: value.name,
      message: safeLogText(value.message),
      stack: safeLogText(value.stack || "").slice(0, 4000),
    };
  if (Array.isArray(value)) {
    const items = value
      .slice(0, 20)
      .map((item) => safeLogValue(item, depth + 1, seen));
    if (value.length > 20)
      items.push(`[${value.length - 20} more items; truncated]`);
    return items;
  }
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, 50))
    result[key] =
      sensitive.test(key) ||
      (key === "body" &&
        ["DANMAKU", "COMMENT"].includes(
          String((value as { kind?: string }).kind),
        )) ||
      ((key === "description" || key === "reply") &&
        Object.prototype.hasOwnProperty.call(value, "reply")) ||
      /^(resolution|user_reply)$/.test(key) ||
      (key.toLowerCase() === "code" && !/^[A-Z_]{2,64}$/.test(String(item)))
        ? "[REDACTED]"
        : safeLogValue(item, depth + 1, seen);
  return result;
}
export function logBody(value: unknown): string {
  const output = JSON.stringify(safeLogValue(value)) ?? String(value);
  return output.length > 8000 ? output.slice(0, 8000) + "…[truncated]" : output;
}
export function logUrl(url: string): string {
  return safeLogText(url.split(/[?#]/)[0]);
}
export type NetworkLog = {
  phase: "request" | "response" | "error";
  id: number;
  method: string;
  url: string;
  status?: number;
  durationMs?: number;
  body?: string;
};
