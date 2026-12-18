export type Driver = {
  pause: () => void;
  seek: (ms: number, play: boolean) => void;
};
export function createTimeline() {
  const observers = new Set<
    (time: number, playing: boolean, speed: number) => void
  >();
  const clock = {
    ms: 0,
    playing: false,
    speed: 1,
    driver: null as Driver | null,
    tick(ms: number, playing: boolean, speed: number) {
      if (!Number.isFinite(ms)) return;
      clock.ms = Math.max(0, Math.floor(ms));
      clock.playing = playing;
      clock.speed = speed;
      observers.forEach((fn) => fn(clock.ms, playing, speed));
    },
    watch(fn: (t: number, p: boolean, s: number) => void) {
      observers.add(fn);
      fn(clock.ms, clock.playing, clock.speed);
      return () => {
        observers.delete(fn);
      };
    },
    bind(driver: Driver) {
      clock.driver = driver;
      return () => {
        if (clock.driver === driver) {
          clock.driver = null;
          clock.tick(clock.ms, false, clock.speed);
        }
      };
    },
  };
  return clock;
}
export type Timeline = ReturnType<typeof createTimeline>;
export type Message = {
  id: string;
  kind: "DANMAKU" | "COMMENT";
  body: string;
  name: string;
  positionMs: number | null;
  spoiler: boolean;
  mine: boolean;
  liked: boolean;
  likes: number;
  featured: boolean;
  status: string;
  createdAt: string;
};
export function placeMessages(items: Message[], lanes: number) {
  const free = Array(lanes).fill(-Infinity);
  const placed: { item: Message; lane: number; start: number }[] = [];
  for (const item of items) {
    const start = item.positionMs;
    if (start == null || item.status !== "VISIBLE") continue;
    const lane = free.findIndex((end) => end <= start);
    if (lane < 0) continue;
    free[lane] = start + 6000;
    placed.push({ item, lane, start });
  }
  return placed;
}
