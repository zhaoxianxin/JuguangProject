import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import { safeLogText, logBody, type NetworkLog } from "@juguang/contracts";

type Level = "log" | "info" | "warn" | "error" | "debug";
type Sink = {
  isDebugBuild?: boolean;
  write(level: string, message: string): void;
};
const runtime = globalThis as typeof globalThis & {
  __juguangLoggerInstalled?: boolean;
};
let sink: Sink | null =
  Platform.OS === "web"
    ? null
    : requireOptionalNativeModule<Sink>("JuguangDebugLog");
const enabled =
  (typeof __DEV__ !== "undefined" && __DEV__) || sink?.isDebugBuild === true;
export const nativeLoggingEnabled = enabled;
if (!enabled) sink = null;
function native(level: Level, text: string) {
  try {
    sink?.write(level, safeLogText(text).slice(0, 12000));
  } catch {
    /* Debug sink never affects business code. */
  }
}
if (enabled && Platform.OS !== "web" && !runtime.__juguangLoggerInstalled) {
  runtime.__juguangLoggerInstalled = true;
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      // Preserve RN DevTools, LogBox, and error semantics.
      original(...args);
      try {
        const message = args
          .map((value) =>
            typeof value === "string" ? safeLogText(value) : logBody(value),
          )
          .join(" ");
        native(level, `[JS] ${message}`);
      } catch {
        native(level, "[JS] [unserializable log value]");
      }
    };
  }
  console.info(
    sink
      ? "[Juguang] native logging ready"
      : "[Juguang] native log module unavailable; rebuild the Debug app to enable Xcode/Logcat output",
  );
}
export function networkLog(event: NetworkLog) {
  if (!enabled) return;
  const direction =
    event.phase === "request" ? "→" : event.phase === "response" ? "←" : "!";
  const line = `[API #${event.id}] ${direction} ${event.method} ${event.url}${event.status === undefined ? "" : ` ${event.status}`}${event.durationMs === undefined ? "" : ` ${event.durationMs}ms`}${event.body === undefined ? "" : `\n[API #${event.id}] body: ${event.body}`}`;
  // API output is already sanitized by the shared transport.
  // Expected 401/refresh diagnostics must not create LogBox warning banners.
  console.info(line);
}
