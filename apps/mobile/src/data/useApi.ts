import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { api } from "../api";
import { observeHistory } from "./playback-progress";
import { useSession } from "../session";
import { catalogCache } from "./catalog-cache";
import { isPublicCatalog } from "./cache-core";
import { isConnectionError } from "../network/retry";
type Result<T> = {
  key: string;
  data: T;
  fromCache: boolean;
  updatedAt: number;
};
export function useApi<T>(path: string | null, refreshVersion = 0) {
  const { session } = useSession();
  const publicData = isPublicCatalog(path);
  const key = JSON.stringify([
    path,
    publicData ? "public" : (session?.user.id ?? "guest"),
  ]);
  const recovery = useRef({ key, remaining: 2 });
  if (recovery.current.key !== key) recovery.current = { key, remaining: 2 };
  const [result, setResult] = useState<Result<T> | null>(() => {
    const cached = catalogCache.peek<T>(path);
    return cached ? { key, ...cached, fromCache: true } : null;
  });
  const [problem, setProblem] = useState({ key, message: "" });
  const [manualKey, setManualKey] = useState<string | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useFocusEffect(
    useCallback(() => {
      if (!path) return;
      let active = true,
        hasFreshData = false,
        timedOut = false;
      const controller = new AbortController();
      let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 15000);
      setProblem({ key, message: "" });
      setLoadingKey(key);
      if (publicData)
        void catalogCache.read<T>(path).then((cached) => {
          if (active && !hasFreshData && cached)
            setResult({ key, ...cached, fromCache: true });
        });
      void api<T>(path, { signal: controller.signal })
        .then((data) => {
          hasFreshData = true;
          if (!active) return;
          setResult({ key, data, fromCache: false, updatedAt: Date.now() });
          if (publicData) void catalogCache.put(path, data);
        })
        .catch((error) => {
          if (active) {
            if (
              (timedOut || isConnectionError(error)) &&
              recovery.current.remaining > 0
            ) {
              recovery.current.remaining--;
              recoveryTimer = setTimeout(() => {
                if (active) setVersion((v) => v + 1);
              }, 1500);
            }
            setProblem({
              key,
              message: timedOut
                ? "连接超时，请稍后重试"
                : error instanceof TypeError
                  ? "网络暂时不可用，请稍后重试"
                  : error.message || "暂时无法连接服务",
            });
          }
        })
        .finally(() => {
          clearTimeout(timer);
          if (active) {
            setLoadingKey(null);
            setManualKey(null);
          }
        });
      // A final progress PUT can finish after the previous screen regains focus.
      const unwatch = path.startsWith("/me/history")
        ? observeHistory(() => setVersion((x) => x + 1))
        : undefined;
      const resume = AppState.addEventListener("change", (state) => {
        if (state === "active") {
          recovery.current = { key, remaining: 2 };
          setVersion((v) => v + 1);
        }
      });
      return () => {
        unwatch?.();
        resume.remove();
        active = false;
        clearTimeout(timer);
        clearTimeout(recoveryTimer);
        controller.abort();
      };
    }, [key, version, refreshVersion]),
  );
  const current = result?.key === key ? result : null;
  return {
    data: current?.data ?? null,
    error: problem.key === key ? problem.message : "",
    fromCache: current?.fromCache ?? false,
    updatedAt: current?.updatedAt ?? null,
    refreshing: manualKey === key,
    revalidating: loadingKey === key,
    reload: () => {
      recovery.current = { key, remaining: 2 };
      setManualKey(key);
      setVersion((x) => x + 1);
    },
  };
}
