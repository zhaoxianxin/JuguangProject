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
async function read() {
  if (Platform.OS === "web") return sessionStorage.getItem("juguang.session");
  return SecureStore.getItemAsync("juguang.session");
}
export async function saveSession(value: Tokens | null) {
  tokens = value;
  client.session = value;
  onChange(value);
  const text = value ? JSON.stringify(value) : null;
  if (Platform.OS === "web") {
    if (text) sessionStorage.setItem("juguang.session", text);
    else sessionStorage.removeItem("juguang.session");
  } else if (text) await SecureStore.setItemAsync("juguang.session", text);
  else await SecureStore.deleteItemAsync("juguang.session");
}
export async function restoreSession() {
  try {
    const raw = await read();
    if (raw) {
      tokens = JSON.parse(raw);
      client.session = tokens;
      onChange(tokens);
    }
  } catch {
    await saveSession(null);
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
  saveSession,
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
