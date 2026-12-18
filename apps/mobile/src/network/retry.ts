export function isConnectionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as { name?: string; message?: string; code?: string };
  if (value.name === "AbortError") return false;
  return (
    /network|internet|connection|offline|timed?\s*out|NSURLErrorDomain|ECONN|ENET|网络|联网|连接/i.test(
      `${value.message ?? ""} ${value.code ?? ""}`,
    ) ||
    (value.name === "TypeError" && /fetch/i.test(value.message ?? ""))
  );
}
function cancelled(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  const error = new Error("Request cancelled");
  error.name = "AbortError";
  return error;
}
function pause(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(cancelled(signal));
      return;
    }
    const done = () => {
      signal?.removeEventListener("abort", abort);
      resolve();
    };
    const timer = setTimeout(done, milliseconds);
    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      reject(cancelled(signal!));
    };
    signal?.addEventListener("abort", abort, { once: true });
  });
}
// Retry transport failures only. HTTP errors, validation errors and denied
// authentication are responses and never enter this retry loop.
export async function retryConnection<T>(
  work: () => Promise<T>,
  {
    signal,
    delays = [500, 1000, 2000, 4000],
    onRetry,
  }: {
    signal?: AbortSignal;
    delays?: readonly number[];
    onRetry?: (attempt: number) => void;
  } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw cancelled(signal);
    try {
      return await work();
    } catch (error) {
      if (
        signal?.aborted ||
        !isConnectionError(error) ||
        attempt >= delays.length
      )
        throw error;
      onRetry?.(attempt + 1);
      await pause(delays[attempt], signal);
    }
  }
}
export const networkFetch: typeof fetch = async (
  input,
  init: RequestInit = {},
) => {
  const method = (
    init.method ??
    (typeof Request !== "undefined" && input instanceof Request
      ? input.method
      : "GET")
  ).toUpperCase();
  // Never automatically replay writes or refresh-token rotation requests.
  if (!["GET", "HEAD"].includes(method)) return fetch(input, init);
  const timeout = AbortSignal.timeout(30000);
  const signal = init.signal
    ? AbortSignal.any([init.signal, timeout])
    : timeout;
  return retryConnection(() => fetch(input, { ...init, signal }), {
    signal,
    delays: [500, 1000, 2000, 4000, 8000],
    onRetry: (attempt) =>
      console.info(
        `[Network] Retrying read after connection failure (${attempt}).`,
      ),
  });
};
