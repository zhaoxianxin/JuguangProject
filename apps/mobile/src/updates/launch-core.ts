export type StartupUpdateDriver = {
  enabled: boolean;
  restore(): Promise<boolean>;
  prepare(): Promise<void>;
  hasPending(): boolean;
  apply(): Promise<void>;
};

async function within<T>(work: Promise<T>, milliseconds: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work.then((value) => ({ finished: true as const, value })),
      new Promise<{ finished: false }>((resolve) => {
        timer = setTimeout(() => resolve({ finished: false }), milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Keep startup presentations unmounted until this decision finishes. A late
// download is cached only; it cannot reload a launch that has already continued.
export async function prepareColdStart(
  driver: StartupUpdateDriver,
  checkTimeout = 5000,
  reloadTimeout = 3000,
) {
  if (!driver.enabled) return "disabled";
  let open = true;
  try {
    const prepared = await within(
      (async () => {
        if (await driver.restore()) return "handoff";
        if (!open) return "closed";
        await driver.prepare();
        return "prepared";
      })(),
      checkTimeout,
    );
    if (!prepared.finished) return "timeout";
    if (prepared.value === "handoff") return "handoff";
    if (prepared.value === "prepared" && driver.hasPending()) {
      // A successful native reload destroys this JS instance. The adapter keeps
      // this promise pending until then, with a watchdog for a failed reload.
      const applied = await within(driver.apply(), reloadTimeout);
      if (!applied.finished) return "reload-timeout";
    }
    return "ready";
  } catch {
    return "failed";
  } finally {
    open = false;
  }
}

export const RELOAD_HANDOFF_KEY = "juguang.update.handoff.v1";
export type ReloadHandoff = {
  version: 1;
  updateId: string;
  runtimeVersion: string;
  createdAt: number;
  shownPopups: string[];
};
export function parseReloadHandoff(
  raw: string | null,
  updateId: string | null,
  runtimeVersion: string | null,
  now = Date.now(),
): ReloadHandoff | null {
  try {
    const value = JSON.parse(raw ?? "null");
    if (
      !value ||
      value.version !== 1 ||
      !updateId ||
      !runtimeVersion ||
      value.updateId !== updateId ||
      value.runtimeVersion !== runtimeVersion ||
      !Number.isFinite(value.createdAt) ||
      now < value.createdAt ||
      now - value.createdAt > 120000 ||
      !Array.isArray(value.shownPopups) ||
      value.shownPopups.length > 100 ||
      !value.shownPopups.every(
        (key: unknown) => typeof key === "string" && key.length <= 512,
      )
    )
      return null;
    return value;
  } catch {
    return null;
  }
}
