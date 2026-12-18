type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};
export type Snapshot<T> = { data: T; updatedAt: number };
type Entry = Snapshot<unknown> & { path: string };
const MAX_AGE = 24 * 60 * 60 * 1000;
const MAX_BYTES = 1024 * 1024;
export function isPublicCatalog(path: string | null) {
  if (path?.startsWith("/search?"))
    return new URLSearchParams(path.split("?")[1]).get("q") === "";
  return !!path && /^\/(feed|categories|operations|rankings)(\?|$)/.test(path);
}
function validData(path: string, data: unknown) {
  if (path.startsWith("/feed"))
    return (
      !!data &&
      typeof data === "object" &&
      Array.isArray((data as { items: unknown }).items)
    );
  return (
    Array.isArray(data) ||
    (!!data &&
      typeof data === "object" &&
      Array.isArray((data as { items: unknown }).items))
  );
}
export class CatalogCache {
  private entries = new Map<string, Entry>();
  private loaded: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();
  readonly key: string;
  constructor(
    private storage: Storage,
    origin: string,
    version: number,
    private now = Date.now,
  ) {
    this.key = `juguang.public-catalog.${version}.${encodeURIComponent(origin)}`;
  }
  peek<T>(path: string | null): Snapshot<T> | undefined {
    if (!isPublicCatalog(path)) return;
    const x = this.entries.get(path!);
    if (
      x &&
      this.now() - x.updatedAt <= MAX_AGE &&
      x.updatedAt <= this.now() + 60000
    )
      return { data: x.data as T, updatedAt: x.updatedAt };
  }
  private load() {
    if (!this.loaded)
      this.loaded = (async () => {
        try {
          const raw = await this.storage.getItem(this.key);
          if (!raw || raw.length > MAX_BYTES) return;
          const values: unknown = JSON.parse(raw);
          if (!Array.isArray(values)) return;
          for (const x of values.slice(-30))
            if (
              x &&
              isPublicCatalog(x.path) &&
              Number.isFinite(x.updatedAt) &&
              validData(x.path, x.data)
            ) {
              this.entries.set(x.path, x);
            }
        } catch {
          /* Corrupt or unavailable storage never prevents rendering. */
        }
      })();
    return this.loaded;
  }
  async read<T>(path: string): Promise<Snapshot<T> | undefined> {
    if (!isPublicCatalog(path)) return;
    await this.load();
    return this.peek<T>(path);
  }
  async put<T>(path: string, data: T) {
    if (!isPublicCatalog(path) || !validData(path, data)) return;
    await this.load();
    this.entries.delete(path);
    this.entries.set(path, { path, data, updatedAt: this.now() });
    while (this.entries.size > 30)
      this.entries.delete(this.entries.keys().next().value!);
    const values = [...this.entries.values()].filter((x) => this.peek(x.path));
    let raw = JSON.stringify(values);
    while (raw.length > MAX_BYTES && values.length) {
      values.shift();
      raw = JSON.stringify(values);
    }
    this.saving = this.saving
      .catch(() => {})
      .then(() => this.storage.setItem(this.key, raw))
      .catch(() => {});
    await this.saving;
  }
}
