export type Television = {
  id: string;
  name: string;
  manufacturer: string;
  model: string;
  address: string;
};
export type TelevisionStatus = {
  state: string;
  positionMs: number;
  durationMs: number;
  mediaUrl?: string;
};
export type LanGrant = {
  id: string;
  episodeId: string;
  episodeNo: number;
  title: string;
  durationMs: number;
  positionMs: number;
  mediaUrl: string;
  ended: boolean;
  endReason?: string;
};
export type LanTransport = {
  discover(timeoutMs: number): Promise<Television[]>;
  stopDiscovery(): void;
  connect(
    id: string,
    url: string,
    title: string,
    positionMs: number,
  ): Promise<void>;
  command(id: string, action: string, positionMs: number): Promise<void>;
  status(id: string): Promise<TelevisionStatus>;
};
type Api = <T>(path: string, body?: object, method?: string) => Promise<T>;
export type LanView = {
  device: Television;
  grant: LanGrant;
  paused: boolean;
  positionMs: number;
};

/** Owns exactly one renderer and grant; late connects and polling responses cannot revive a closed session. */
export class LanSession {
  current: LanView | null = null;
  private generation = 0;
  private busy = false;
  private played = false;
  private pending: Promise<void> = Promise.resolve();
  constructor(
    private transport: LanTransport,
    private api: Api,
    private changed: (value: LanView | null) => void,
  ) {}
  private async revoke(grant: LanGrant) {
    await this.api("/lan-casts/" + grant.id, undefined, "DELETE").catch(
      () => {},
    );
  }
  async connect(
    device: Television,
    sid: string,
    positionMs: number,
    autoNext: boolean,
  ) {
    await this.disconnect();
    const key = ++this.generation;
    const grant = await this.api<LanGrant>(
      "/play-sessions/" + sid + "/lan-cast",
      { positionMs, autoNext },
    );
    if (key !== this.generation) {
      await this.revoke(grant);
      return;
    }
    this.current = {
      device,
      grant,
      paused: false,
      positionMs: grant.positionMs,
    };
    this.busy = true;
    try {
      await this.transport.connect(
        device.id,
        grant.mediaUrl,
        grant.title + " · 第 " + grant.episodeNo + " 集",
        grant.positionMs,
      );
      if (key !== this.generation) return;
      this.played = false;
      this.changed(this.current);
    } catch (error) {
      if (key === this.generation) await this.disconnect();
      throw error;
    } finally {
      if (key === this.generation) this.busy = false;
    }
  }
  poll() {
    if (this.busy) return Promise.resolve();
    const work = this.pollOnce();
    this.pending = work;
    return work;
  }
  private async pollOnce() {
    const value = this.current,
      key = this.generation;
    if (!value || this.busy) return;
    this.busy = true;
    try {
      const remote = await this.transport.status(value.device.id);
      if (key !== this.generation) return;
      if (remote.mediaUrl && remote.mediaUrl !== value.grant.mediaUrl) {
        // The TV's owner selected other content. Revoke our grant without stopping their new video.
        this.current = null;
        this.generation++;
        this.busy = false;
        await this.revoke(value.grant);
        this.changed(null);
        throw Error("电视已切换到其他内容，投屏已结束");
      }
      const positionMs = Math.min(
        value.grant.durationMs,
        Math.max(0, Math.round(remote.positionMs)),
      );
      const nearEnd =
        Math.max(value.positionMs, positionMs) >=
        value.grant.durationMs - Math.min(2000, value.grant.durationMs / 5);
      if (
        !value.grant.ended &&
        this.played &&
        remote.state === "STOPPED" &&
        nearEnd
      ) {
        const next = await this.api<LanGrant>(
          "/lan-casts/" + value.grant.id + "/next",
          { episodeId: value.grant.episodeId },
        );
        if (key !== this.generation) return;
        if (next.episodeId !== value.grant.episodeId) {
          await this.transport.connect(
            value.device.id,
            next.mediaUrl,
            next.title + " · 第 " + next.episodeNo + " 集",
            0,
          );
          if (key !== this.generation) return;
          this.played = false;
        }
        this.current = {
          device: value.device,
          grant: next,
          positionMs: next.positionMs,
          paused: next.ended,
        };
      } else {
        const grant = await this.api<LanGrant>(
          "/lan-casts/" + value.grant.id + "/pulse",
          {
            episodeId: value.grant.episodeId,
            positionMs: value.grant.ended ? value.grant.durationMs : positionMs,
          },
        );
        if (key !== this.generation) return;
        this.played ||= remote.state === "PLAYING";
        this.current = {
          device: value.device,
          grant,
          positionMs: grant.positionMs,
          paused: remote.state !== "PLAYING",
        };
      }
      if (key === this.generation) this.changed(this.current);
    } finally {
      if (key === this.generation) this.busy = false;
    }
  }
  async command(action: "PLAY" | "PAUSE" | "SEEK", delta = 0) {
    await this.pending.catch(() => {});
    const value = this.current,
      key = this.generation;
    if (!value || this.busy) return;
    this.busy = true;
    try {
      if (value.grant.ended && action === "PLAY") {
        const grant = await this.api<LanGrant>(
          "/lan-casts/" + value.grant.id + "/replay",
          {},
        );
        if (key !== this.generation) return;
        await this.transport.connect(
          value.device.id,
          grant.mediaUrl,
          grant.title,
          0,
        );
        if (key !== this.generation) return;
        this.played = false;
        this.current = {
          device: value.device,
          grant,
          paused: false,
          positionMs: 0,
        };
      } else {
        const position = Math.max(
          0,
          Math.min(value.grant.durationMs - 1, value.positionMs + delta),
        );
        await this.transport.command(value.device.id, action, position);
        if (key !== this.generation) return;
        this.current = {
          ...value,
          positionMs: action === "SEEK" ? position : value.positionMs,
          paused:
            action === "PAUSE"
              ? true
              : action === "PLAY"
                ? false
                : value.paused,
        };
      }
      if (key === this.generation) this.changed(this.current);
    } finally {
      if (key === this.generation) this.busy = false;
    }
  }
  async disconnect() {
    const value = this.current;
    this.generation++;
    this.current = null;
    this.busy = false;
    this.played = false;
    if (value) {
      await Promise.allSettled([
        this.transport.command(value.device.id, "STOP", 0),
        this.revoke(value.grant),
      ]);
    }
    this.changed(null);
  }
}
