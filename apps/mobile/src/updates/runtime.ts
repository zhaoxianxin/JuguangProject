import { AppState, Platform } from "react-native";
import * as Updates from "expo-updates";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { shownPopups } from "../startup/presentation";
import { UpdateCoordinator, type UpdateTrace } from "./coordinator";
import { logBody } from "@juguang/contracts";
import runtimeConfig from "../../config/runtime.json";
import release from "../../config/version.json";
import { sameRnVersion } from "./version-policy";
import { retryConnection } from "../network/retry";
import {
  parseReloadHandoff,
  prepareColdStart,
  RELOAD_HANDOFF_KEY,
  type ReloadHandoff,
} from "./launch-core";

let route: string | null = null;
let startupMayApply = false;
let foregroundMayApply = false;
let reloadRequested = false;
let downloadedId: string | null = null;
let versionHeaderMode: "unconfigured" | "native" | "manifest-only" =
  "unconfigured";
const canApply = () =>
  AppState.currentState === "active" &&
  (startupMayApply ||
    (foregroundMayApply &&
      route !== null &&
      ["/", "/theater", "/following", "/me"].includes(route)));

function diagnostic(message: string, details?: unknown) {
  try {
    console.info(
      `[Updates] ${message}${details === undefined ? "" : " " + logBody(details)}`,
    );
  } catch {
    /* Console forwarding must never affect app startup. */
  }
}
function manifestInfo(value: unknown) {
  const manifest = value as { id?: string; metadata?: unknown } | undefined;
  return { remoteUpdateId: manifest?.id, remoteVersion: manifest?.metadata };
}
function context() {
  return {
    configuredUrl: runtimeConfig.apiOrigin + runtimeConfig.updatesPath,
    runningRN: `${release.versionName}.${release.formatVersion}`,
    enabled: Updates.isEnabled,
    runtimeVersion: Updates.runtimeVersion,
    currentUpdateId: Updates.updateId,
    embedded: Updates.isEmbeddedLaunch,
    versionHeaderMode,
    route,
    appState: AppState.currentState,
  };
}
function reportUpdate(event: UpdateTrace) {
  const messages: Partial<Record<UpdateTrace["event"], string>> = {
    disabled: "跳过检查：expo-updates 未启用，继续使用当前 RN 包。",
    joined: "复用进行中的检查或下载任务，等待该任务的结果。",
    pending: "已有完整下载的更新包，检查是否可以重载。",
    throttled: "跳过检查：普通检查仍在 5 分钟间隔内。",
    "check-start": "开始检查 RN 更新。",
    "download-start": "开始下载 RN 更新包。",
    "download-complete": "下载完成，更新包已缓存；尚未确认新 RN 已加载。",
    "download-current": "下载阶段未取得不同版本，保留当前 RN，不重载。",
    prepared: "更新包准备完成，等待启动协调器或前台恢复安全应用。",
    deferred: "暂缓重载：当前启动阶段、页面或前后台状态不允许刷新。",
    "reload-busy": "重载正在进行，跳过重复请求。",
    "reload-already-requested": "已请求原生重载，等待新 RN 启动。",
    "reload-start": "准备交接启动状态并请求原生重载。",
    "reload-requested": "原生重载请求已提交；以新 RN 启动日志确认更新成功。",
    waiting: "仍在等待原生更新任务返回，尚未得到结果。",
    failed: "更新任务失败，保留当前 RN；没有完成替换。",
  };
  let message = messages[event.event] ?? event.event;
  if (event.event === "check-complete") {
    message = event.isAvailable
      ? "检查完成：发现可用的新 RN 包。"
      : event.reason === "same-rn-version"
        ? "检查完成：版本号和 build 相同，跳过下载与重载。"
        : "检查完成：没有可用的新 RN 包，保留本地版本。";
  }
  const error = event.error as
    { name?: string; code?: string; message?: string } | undefined;
  diagnostic(message, {
    event: event.event,
    ...context(),
    stage: event.stage,
    reason: event.reason,
    elapsedMs: event.elapsedMs,
    ...(event.manifest ? manifestInfo(event.manifest) : {}),
    ...(error
      ? {
          error: {
            name: error.name,
            code: error.code,
            message: error.message ?? String(error),
          },
        }
      : {}),
  });
}

function configureVersionHeaders() {
  if (versionHeaderMode === "manifest-only") return;
  try {
    if (typeof Updates.setUpdateRequestHeadersOverride !== "function")
      throw new Error("当前原生更新模块未提供版本请求头覆盖接口。");
    Updates.setUpdateRequestHeadersOverride({
      "X-Juguang-RN-Version": release.versionName,
      "X-Juguang-RN-Build": String(release.formatVersion),
    });
    versionHeaderMode = "native";
  } catch (error) {
    // Existing installed apps may predate the native requestHeaders allowlist.
    // The headers are only an optimization: continue Expo's standard check and
    // enforce same-version protection from manifest metadata before downloading.
    versionHeaderMode = "manifest-only";
    const details = error as { code?: string; message?: string };
    diagnostic("原生版本请求头不可覆盖，继续检查更新；使用清单版本校验。", {
      code: details?.code,
      message: details?.message ?? String(error),
      ...context(),
    });
  }
}

// One coordinator owns both boot preparation and later foreground checks, so
// a cold-start download that exceeds its UI budget is never downloaded twice.
const coordinator = new UpdateCoordinator(
  {
    enabled: Platform.OS !== "web" && Updates.isEnabled,
    check: async () => {
      // Version hints are anonymous, and refreshed from this running JS bundle
      // rather than the installed native app's older configuration.
      configureVersionHeaders();
      const result = await retryConnection(
        () => Updates.checkForUpdateAsync(),
        {
          onRetry: (attempt) =>
            diagnostic("检查连接失败，正在有限重试。", { attempt }),
        },
      );
      if (
        result.isAvailable &&
        sameRnVersion(result.manifest, release, Platform.OS)
      ) {
        return { ...result, isAvailable: false, reason: "same-rn-version" };
      }
      return result;
    },
    fetch: async () => {
      const result = await Updates.fetchUpdateAsync();
      if (result.isNew && sameRnVersion(result.manifest, release, Platform.OS))
        return { isNew: false };
      if (result.isNew) downloadedId = result.manifest.id;
      return result;
    },
    reload: async () => {
      if (!downloadedId || !Updates.runtimeVersion)
        throw new Error("Missing update identity");
      const handoff: ReloadHandoff = {
        version: 1,
        updateId: downloadedId,
        runtimeVersion: Updates.runtimeVersion,
        createdAt: Date.now(),
        shownPopups: [...shownPopups].slice(-100),
      };
      await AsyncStorage.setItem(RELOAD_HANDOFF_KEY, JSON.stringify(handoff));
      // Storage can be slow. Recheck after writing so an expired startup decision
      // or an app that just entered background cannot initiate a late reload.
      if (!canApply()) {
        await AsyncStorage.removeItem(RELOAD_HANDOFF_KEY);
        throw new Error("Update reload deferred");
      }
      await Updates.reloadAsync();
      reloadRequested = true;
    },
  },
  canApply,
  Date.now,
  reportUpdate,
);

let arrivedFromReload = false;
let initializeTask: Promise<void> | null = null;
// Local storage only: consume the handoff before showing even a revised
// consent screen. Time spent reading terms must not expire the reload context.
export function initializeStartupUpdates(): Promise<void> {
  if (initializeTask) return initializeTask;
  initializeTask = (async () => {
    diagnostic("当前实际运行的 RN 包。", context());
    if (Platform.OS === "web" || !Updates.isEnabled) return;
    const raw = await AsyncStorage.getItem(RELOAD_HANDOFF_KEY);
    const handoff = parseReloadHandoff(
      raw,
      Updates.updateId,
      Updates.runtimeVersion,
    );
    if (raw) await AsyncStorage.removeItem(RELOAD_HANDOFF_KEY);
    if (!handoff) return;
    for (const key of handoff.shownPopups) shownPopups.add(key);
    arrivedFromReload = true;
    diagnostic("更新确认：目标更新包的 RN 已加载，启动交接完成。", context());
  })().catch((error) => {
    initializeTask = null;
    throw error;
  });
  return initializeTask;
}

let startupTask: Promise<void> | null = null;
export function prepareStartupUpdates(): Promise<void> {
  if (startupTask) return startupTask;
  startupTask = (async () => {
    try {
      const outcome = await prepareColdStart({
        enabled: Platform.OS !== "web" && Updates.isEnabled,
        restore: async () => {
          await initializeStartupUpdates();
          return arrivedFromReload;
        },
        prepare: () => coordinator.check({ force: true, apply: false }),
        hasPending: () => coordinator.hasPendingUpdate,
        apply: async () => {
          startupMayApply = true;
          await coordinator.apply();
          if (reloadRequested) await new Promise<void>(() => {});
        },
      });
      diagnostic("启动更新决策结束，继续进入当前可用 RN 页面。", {
        outcome,
        ...context(),
      });
    } finally {
      startupMayApply = false;
    }
  })();
  return startupTask;
}

export function setUpdateRoute(value: string | null) {
  route = value;
}
export function applyPendingUpdate() {
  return coordinator.apply();
}
export async function resumeUpdates() {
  foregroundMayApply = true;
  await coordinator.check({ force: true, apply: false });
  // The reused job may be a late boot download prepared with apply:false.
  // Explicitly apply it only after a genuine foreground transition.
  await coordinator.apply();
}
