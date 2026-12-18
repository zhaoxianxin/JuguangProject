import { ApiError, type PlaySession } from "@juguang/contracts";
import { api, currentSession } from "../api";

const listeners = new Set<() => void>();
export function observeHistory(refresh: () => void) {
  listeners.add(refresh);
  return () => {
    listeners.delete(refresh);
  };
}

// One writer per playback session. Pausing, leaving and reaching the end can all
// report the same frame. Keep the latest sequence monotonic even after a retry.
export function progressWriter(session: PlaySession, reset: () => void) {
  const owner = currentSession()?.user.id;
  let sent: number | undefined;
  let seq = 0;
  let excluded = false;
  return async (positionMs: number) => {
    if (
      excluded ||
      !owner ||
      currentSession()?.user.id !== owner ||
      !session.historyEpoch ||
      !Number.isSafeInteger(positionMs) ||
      positionMs <= 0 ||
      positionMs === sent
    )
      return;
    const sequence = ++seq;
    sent = positionMs;
    try {
      const result = await api<{ accepted: boolean }>(
        "/play-sessions/" + session.playSessionId + "/progress",
        {
          method: "PUT",
          body: JSON.stringify({
            historyEpoch: session.historyEpoch,
            seq: sequence,
            positionMs,
          }),
        },
      );
      if (sequence !== seq) return;
      if (!result.accepted) {
        excluded = true;
        return;
      }
      if (currentSession()?.user.id === owner)
        listeners.forEach((refresh) => refresh());
    } catch (e) {
      if (sequence !== seq) return;
      sent = undefined;
      if (e instanceof ApiError && e.code === "HISTORY_EPOCH_MISMATCH") {
        excluded = true;
        reset();
      }
    }
  };
}
