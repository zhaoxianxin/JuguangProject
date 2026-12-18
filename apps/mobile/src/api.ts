import { networkLog, nativeLoggingEnabled } from "./nativeLogger";
import { Platform } from "react-native";
import { API_ORIGIN } from "./config";
import { networkFetch } from "./network/retry";
import * as SecureStore from "expo-secure-store";
import { TokenClient, Tokens } from "@juguang/contracts";
export const BASE = API_ORIGIN;
let tokens: Tokens | null = null;

let onChange: (x: Tokens | null) => void = () => {};
export function setSessionListener(listener: typeof onChange) {
  onChange = listener;
}
const sessionKey = "juguang.session";
let revision = 0;
let writes = Promise.resolve();
function activate(value: Tokens | null) {
  tokens = value;
  client.session = value;
  onChange(value);
}
// Serialize writes so an old refresh cannot finish after logout or account switch.
function persist(value: Tokens | null, version: number) {
  const write = writes.then(async () => {
    if (version !== revision) return;
    const text = value ? JSON.stringify(value) : null;
    if (Platform.OS === "web") {
      if (text) sessionStorage.setItem(sessionKey, text);
      else sessionStorage.removeItem(sessionKey);
    } else if (text) await SecureStore.setItemAsync(sessionKey, text);
    else await SecureStore.deleteItemAsync(sessionKey);
  });
  writes = write.catch(() => {});
  return write;
}
// A rotated refresh token is already valid and the previous one is spent.
// A local storage error must not turn a successful renewal into a failed API call.
async function renewSession(value: Tokens | null) {
  const version = ++revision;
  activate(value);
  try {
    await persist(value, version);
  } catch {
    if (nativeLoggingEnabled)
      console.info("[Session] Secure storage unavailable, retrying.");
    setTimeout(() => {
      if (version === revision) void persist(value, version).catch(() => {});
    }, 2000);
  }
}
export async function saveSession(value: Tokens | null) {
  if (!value) return renewSession(null);
  const version = ++revision;
  try {
    await persist(value, version);
  } catch {
    throw new Error("无法安全保存登录信息，请解锁设备后重试。");
  }
  if (version === revision) activate(value);
}
export async function restoreSession() {
  const version = revision;
  try {
    const raw =
      Platform.OS === "web"
        ? sessionStorage.getItem(sessionKey)
        : await SecureStore.getItemAsync(sessionKey);
    if (raw && version === revision) activate(JSON.parse(raw));
  } catch {
    // A locked or temporarily inaccessible keychain is not a logout request.
    if (nativeLoggingEnabled)
      console.info("[Session] Could not restore secure session.");
  }
}
export function currentSession() {
  return tokens;
}
export function mediaUrl(url: string) {
  if (url.startsWith("/")) return BASE + url;
  const parsed = new URL(url);
  return BASE + parsed.pathname + parsed.search;
}
export function requestKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
const client = new TokenClient<Tokens>(
  null,
  BASE + "/api/v1/auth/refresh",
  renewSession,
  nativeLoggingEnabled ? networkLog : undefined,
  Platform.OS === "web" ? undefined : networkFetch,
);
export async function api<T = any>(
  path: string,
  init: RequestInit = {},
  _retry = true,
): Promise<T> {
  const anonymous =
    path === "/auth/refresh" ||
    path.startsWith("/auth/sms/") ||
    path === "/auth/social" ||
    path === "/auth/providers" ||
    path === "/auth/apple/challenge" ||
    path.startsWith("/store/products") ||
    /^\/(feed|categories|search|rankings|operations|home-popup)([/?]|$)/.test(
      path,
    ) ||
    /^\/dramas\/[^/]+\/episodes$/.test(path);
  return client.json<T>(BASE + "/api/v1" + path, init, anonymous);
}
export const post = <T = any>(
  path: string,
  body: unknown = {},
  headers: Record<string, string> = {},
) => api<T>(path, { method: "POST", body: JSON.stringify(body), headers });
