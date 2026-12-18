import { TokenClient, type TokenPair } from "@juguang/contracts";
let initial: TokenPair | null = null;
try {
  initial = JSON.parse(
    sessionStorage.getItem("juguang.admin.tokens") || "null",
  );
} catch {
  /* Invalid local data requires sign-in. */
}
export const authClient = new TokenClient(
  initial,
  "/admin/v1/session/refresh",
  (value) => {
    if (value)
      sessionStorage.setItem("juguang.admin.tokens", JSON.stringify(value));
    else {
      sessionStorage.removeItem("juguang.admin.tokens");
      window.dispatchEvent(new Event("juguang:logged-out"));
    }
  },
);
const pending = new Map<string, Promise<any>>();
export async function adminApi<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const work = () =>
    authClient.json<T>(
      "/admin/v1" + path,
      options,
      path === "/session" && options.method === "POST",
    );
  if (options.method && options.method !== "GET") {
    pending.clear();
    return work().finally(() => pending.clear());
  }
  const key = JSON.stringify([authClient.session?.accessToken, path]);
  const existing = pending.get(key);
  if (existing) return existing;
  const request = work().finally(() => {
    if (pending.get(key) === request) pending.delete(key);
  });
  pending.set(key, request);
  return request;
}
export const adminFetch = (url: string, init: RequestInit = {}) =>
  authClient.fetch(url, init);
