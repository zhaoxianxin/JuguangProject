export type UpdateTrace = {
  event:
    | "disabled"
    | "joined"
    | "pending"
    | "throttled"
    | "check-start"
    | "check-complete"
    | "download-start"
    | "download-complete"
    | "download-current"
    | "prepared"
    | "deferred"
    | "reload-busy"
    | "reload-already-requested"
    | "reload-start"
    | "reload-requested"
    | "waiting"
    | "failed";
  stage?: "check" | "download" | "reload";
  isAvailable?: boolean;
  reason?: string;
  manifest?: unknown;
  elapsedMs?: number;
  error?: unknown;
};
export type UpdateDriver = {
  enabled: boolean;
  check(): Promise<{
    isAvailable: boolean;
    reason?: string;
    manifest?: unknown;
  }>;
  fetch(): Promise<{ isNew: boolean; manifest?: unknown }>;
  reload(): Promise<void>;
};
// The startup gate prepares without applying; foreground checks reload only on
// safe routes. Every decision is observable without changing failure fallback.
export class UpdateCoordinator {
  private job: Promise<void> | null = null;
  private pending = false;
  private applying = false;
  private attempted = false;
  private lastCheck: number | null = null;
  constructor(
    private driver: UpdateDriver,
    private canApply: () => boolean,
    private now = Date.now,
    private reporter?: (event: UpdateTrace) => void,
  ) {}
  private emit(event: UpdateTrace) {
    try {
      this.reporter?.(event);
    } catch {
      /* Diagnostics cannot interrupt updates. */
    }
  }
  private observe<T>(
    stage: "check" | "download" | "reload",
    work: () => Promise<T>,
  ): Promise<T> {
    const startedAt = this.now();
    const timer = setTimeout(
      () =>
        this.emit({
          event: "waiting",
          stage,
          elapsedMs: this.now() - startedAt,
        }),
      10000,
    );
    try {
      const task = work();
      // Observe the original promise without adding another async boundary.
      void task.then(
        () => clearTimeout(timer),
        () => clearTimeout(timer),
      );
      return task;
    } catch (error) {
      clearTimeout(timer);
      throw error;
    }
  }
  get hasPendingUpdate() {
    return this.pending;
  }
  check({
    force = false,
    apply = true,
  }: { force?: boolean; apply?: boolean } = {}) {
    if (!this.driver.enabled) {
      this.emit({ event: "disabled" });
      return Promise.resolve();
    }
    if (this.job) {
      this.emit({ event: "joined" });
      return this.job;
    }
    if (this.pending) {
      this.emit({ event: "pending" });
      return apply ? this.apply() : Promise.resolve();
    }
    if (
      !force &&
      this.lastCheck !== null &&
      this.now() - this.lastCheck < 5 * 60 * 1000
    ) {
      this.emit({ event: "throttled" });
      return Promise.resolve();
    }
    this.lastCheck = this.now();
    this.emit({ event: "check-start" });
    this.job = (async () => {
      let stage: "check" | "download" = "check";
      try {
        const startedAt = this.now();
        const available = await this.observe("check", () =>
          this.driver.check(),
        );
        this.emit({
          event: "check-complete",
          isAvailable: available.isAvailable,
          reason: available.reason,
          manifest: available.manifest,
          elapsedMs: this.now() - startedAt,
        });
        if (!available.isAvailable) return;
        stage = "download";
        this.emit({ event: "download-start" });
        const downloadStarted = this.now();
        const downloaded = await this.observe("download", () =>
          this.driver.fetch(),
        );
        if (downloaded.isNew) {
          this.pending = true;
          this.emit({
            event: "download-complete",
            manifest: downloaded.manifest,
            elapsedMs: this.now() - downloadStarted,
          });
          if (apply) await this.apply();
          else this.emit({ event: "prepared" });
        } else
          this.emit({
            event: "download-current",
            elapsedMs: this.now() - downloadStarted,
          });
      } catch (error) {
        this.emit({ event: "failed", stage, error });
      } finally {
        this.job = null;
      }
    })();
    return this.job;
  }
  async apply() {
    if (!this.pending) return;
    if (this.applying) {
      this.emit({ event: "reload-busy" });
      return;
    }
    if (this.attempted) {
      this.emit({ event: "reload-already-requested" });
      return;
    }
    if (!this.canApply()) {
      this.emit({ event: "deferred" });
      return;
    }
    this.applying = true;
    this.attempted = true;
    this.emit({ event: "reload-start" });
    try {
      await this.observe("reload", () => this.driver.reload());
      // This confirms the reload request, not that a new JS bundle has started.
      this.emit({ event: "reload-requested" });
    } catch (error) {
      this.attempted = false;
      this.emit({ event: "failed", stage: "reload", error });
    } finally {
      this.applying = false;
    }
  }
}
