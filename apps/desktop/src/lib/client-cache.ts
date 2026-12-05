// The desktop webview shares this cache across routes for the active session.
const maxEntries = 512;
const maxSize = 16 * 1024 * 1024;

type Entry = { value: unknown; savedAt: number; size: number };

export class ClientCache {
  private entries = new Map<string, Entry>();
  private pending = new Map<string, Promise<unknown>>();
  private size = 0;

  constructor(
    private readonly measure: (key: string, value: unknown) => number =
      (key, value) => 2 * (key.length + JSON.stringify(value).length),
    private readonly byteLimit = maxSize,
  ) {}

  peek<T>(key: string, maxAge: number): { value: T; savedAt: number } | undefined {
    const entry = this.entries.get(key);
    if (!entry) return;
    if (Date.now() - entry.savedAt >= maxAge) return;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return { value: entry.value as T, savedAt: entry.savedAt };
  }

  async read<T>(key: string, maxAge: number, load: () => Promise<T>, shouldStore?: (value: T) => boolean): Promise<T> {
    const cached = this.peek<T>(key, maxAge);
    if (cached) return cached.value;
    const existing = this.pending.get(key);
    if (existing) return existing as Promise<T>;

    const flight: Promise<T> = Promise.resolve().then(load).then((value) => {
      // A write may have superseded this response while it was in flight.
      if (value != null && this.pending.get(key) !== flight) return this.read(key, maxAge, load, shouldStore);
      if (value != null && (!shouldStore || shouldStore(value))) {
        const size = this.measure(key, value);
        if (size <= this.byteLimit) {
          this.remove(key);
          this.entries.set(key, { value, size, savedAt: Date.now() });
          this.size += size;
          while (this.entries.size > maxEntries || this.size > this.byteLimit) {
            this.remove(this.entries.keys().next().value!);
          }
        }
      }
      return value;
    }).finally(() => {
      if (this.pending.get(key) === flight) this.pending.delete(key);
    });
    this.pending.set(key, flight);
    return flight;
  }

  update<T>(matches: (key: string) => boolean, change: (value: T) => T) {
    for (const [key, entry] of this.entries) {
      if (matches(key)) entry.value = change(entry.value as T);
    }
    for (const key of this.pending.keys()) if (matches(key)) this.pending.delete(key);
  }

  invalidate(matches: (key: string) => boolean) {
    for (const key of this.entries.keys()) if (matches(key)) this.remove(key);
    for (const key of this.pending.keys()) if (matches(key)) this.pending.delete(key);
  }

  private remove(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.size -= entry.size;
    this.entries.delete(key);
  }
}
