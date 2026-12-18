import { logBody, logUrl, type NetworkLog } from "./debug-logs";
let requestSequence = 0;
import { ApiError } from "./errors";
export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: any;
}
export class TokenClient<T extends TokenPair = TokenPair> {
  session: T | null;
  private flight: { session: T; promise: Promise<void> } | null = null;
  constructor(
    initial: T | null,
    private refreshUrl: string,
    private persist: (value: T | null) => Promise<void> | void,
    private logger?: (event: NetworkLog) => void,
    private fetcher?: typeof fetch,
  ) {
    this.session = initial;
  }
  async set(value: T | null) {
    this.session = value;
    await this.persist(value);
  }
  async fetch(
    url: string,
    init: RequestInit = {},
    anonymous = false,
  ): Promise<Response> {
    const snapshot = this.session;
    const headers = new Headers(init.headers);
    if (!headers.has("Idempotency-Key"))
      headers.set(
        "Idempotency-Key",
        `${Date.now()}-${Math.random()}-${Math.random()}`,
      );
    const attempt = () => {
      const current = new Headers(headers);
      current.delete("Authorization");
      if (!anonymous && this.session)
        current.set("Authorization", `Bearer ${this.session.accessToken}`);
      return this.transport(url, {
        ...init,
        headers: current,
        credentials: "omit",
        signal: init.signal ?? AbortSignal.timeout(15000),
      });
    };
    const response = await attempt();
    if (
      response.status !== 401 ||
      anonymous ||
      !snapshot ||
      !this.session ||
      init.signal?.aborted
    )
      return response;
    if (String(snapshot.user?.id) !== String(this.session.user?.id))
      throw new ApiError(401, "SESSION_CHANGED", "登录账号已切换，请重新操作");
    if (snapshot.accessToken === this.session.accessToken) {
      if (!this.flight || this.flight.session !== snapshot) {
        const promise = this.refresh(snapshot).finally(() => {
          if (this.flight?.session === snapshot) this.flight = null;
        });
        this.flight = { session: snapshot, promise };
      }
      await this.flight.promise;
    }
    if (!this.session) return response;
    if (String(snapshot.user?.id) !== String(this.session.user?.id))
      throw new ApiError(401, "SESSION_CHANGED", "登录账号已切换，请重新操作");
    return attempt(); // Retry once, with the original body and idempotency key.
  }
  private emit(event: NetworkLog) {
    try {
      this.logger?.(event);
    } catch {
      /* Logging must never interrupt an API call. */
    }
  }
  private async transport(url: string, init: RequestInit): Promise<Response> {
    if (!this.logger) return (this.fetcher ?? fetch)(url, init);
    const base = {
      id: ++requestSequence,
      method: init.method || "GET",
      url: logUrl(url),
    };
    const start = Date.now();
    this.emit({ ...base, phase: "request" });
    try {
      const response = await (this.fetcher ?? fetch)(url, init);
      const event = {
        ...base,
        phase: "response" as const,
        status: response.status,
        durationMs: Date.now() - start,
      };
      const type = response.headers.get("content-type") || "";
      try {
        if (/json/i.test(type) && response.status !== 204) {
          const size = Number(response.headers.get("content-length") || 0);
          if (size > 262144)
            this.emit({ ...event, body: "[JSON larger than 256KiB; omitted]" });
          else
            void response
              .clone()
              .text()
              .then((text) => {
                if (text.length > 262144)
                  this.emit({
                    ...event,
                    body: "[JSON larger than 256KiB; omitted]",
                  });
                else {
                  try {
                    this.emit({ ...event, body: logBody(JSON.parse(text)) });
                  } catch {
                    this.emit({ ...event, body: "[invalid JSON]" });
                  }
                }
              })
              .catch(() =>
                this.emit({ ...event, body: "[response body unavailable]" }),
              );
        } else
          this.emit({
            ...event,
            body: `[${type || "empty/unknown"}; ${response.headers.get("content-length") || "unknown"} bytes]`,
          });
      } catch {
        this.emit({ ...event, body: "[response body unavailable]" });
      }
      return response;
    } catch (error) {
      this.emit({
        ...base,
        phase: "error",
        durationMs: Date.now() - start,
        body: logBody(error),
      });
      throw error;
    }
  }
  private async refresh(snapshot: T) {
    const response = await this.transport(this.refreshUrl, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: snapshot.refreshToken }),
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 401) {
      if (this.session === snapshot) await this.set(null);
      throw new ApiError(401, "AUTH_EXPIRED", "登录已过期，请重新登录");
    }
    if (!response.ok)
      throw new ApiError(
        response.status,
        "REFRESH_UNAVAILABLE",
        "登录续期暂时不可用，请稍后重试",
      );
    const body = await response.json();
    const next = body.data as T;
    if (!next?.accessToken || !next?.refreshToken)
      throw new Error("刷新响应不完整");
    if (this.session === snapshot) await this.set(next);
  }
  async json<R = any>(
    url: string,
    init: RequestInit = {},
    anonymous = false,
  ): Promise<R> {
    const headers = new Headers(init.headers);
    if (!headers.has("Content-Type"))
      headers.set("Content-Type", "application/json");
    const response = await this.fetch(url, { ...init, headers }, anonymous);
    if (response.status === 204) return undefined as R;
    const body = await response.json();
    if (!response.ok)
      throw new ApiError(
        response.status,
        body.code,
        body.message || "请求失败",
      );
    return body.data;
  }
}
