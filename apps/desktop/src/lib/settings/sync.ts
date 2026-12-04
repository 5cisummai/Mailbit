import { parsePortable, portableDefaults, type PortablePatch } from "./portable";

type Cache = { values: PortablePatch; pending: PortablePatch };
type SyncDependencies = {
  getToken: () => string | null;
  getIdentity: (token: string) => Promise<string>;
  getSettings: (token: string) => Promise<unknown>;
  patchSettings: (token: string, patch: PortablePatch) => Promise<unknown>;
  readCache: (userId: string) => unknown;
  writeCache: (userId: string, cache: Cache) => void;
  apply: (settings: PortablePatch) => void;
  report: (error: unknown) => void;
};

function parseResponse(response: unknown): PortablePatch {
  if (!response || typeof response !== "object" || Array.isArray(response) || !Object.hasOwn(response, "settings")) {
    throw new Error("Invalid settings response");
  }
  const parsed = parsePortable((response as { settings: unknown }).settings);
  if (!parsed) throw new Error("Invalid settings response");
  return parsed;
}

function parseCache(raw: unknown): Cache {
  if (raw == null) return { values: {}, pending: {} };
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid settings cache");
  const cache = raw as { values?: unknown; pending?: unknown };
  const values = parsePortable(cache.values);
  const pending = parsePortable(cache.pending);
  if (!values || !pending) throw new Error("Invalid settings cache");
  return { values, pending };
}

export class SettingsSync {
  private token: string | null = null;
  private identity: string | null = null;
  private generation = 0;
  private cache: Cache = { values: {}, pending: {} };
  private staged: PortablePatch = {};
  private ready = false;
  private running = false;
  private applying = false;
  private cacheValid = true;
  private deps: SyncDependencies;

  constructor(deps: SyncDependencies) { this.deps = deps; }

  switchSession(token: string | null, cachedIdentity: string | null = null) {
    if (token === this.token && this.generation !== 0) return;
    this.generation++;
    this.token = token;
    this.identity = null;
    this.ready = false;
    this.running = false;
    this.cache = { values: {}, pending: {} };
    this.cacheValid = true;
    this.staged = {};
    // Global legacy settings are not evidence of account ownership.
    this.apply(portableDefaults);
    if (token && cachedIdentity) this.useIdentity(cachedIdentity);
    if (token) void this.retry();
  }

  private current(generation: number, token: string) {
    return this.generation === generation && this.token === token && this.deps.getToken() === token;
  }

  private apply(values: PortablePatch) {
    this.applying = true;
    try { this.deps.apply(values); } finally { this.applying = false; }
  }

  private useIdentity(identity: string) {
    this.identity = identity;
    try {
      this.cache = parseCache(this.deps.readCache(identity));
      this.cacheValid = true;
    }
    catch (error) {
      this.deps.report(error);
      this.cache = { values: {}, pending: {} };
      this.cacheValid = false;
    }
    this.cache.values = { ...this.cache.values, ...this.staged };
    this.cache.pending = { ...this.cache.pending, ...this.staged };
    this.staged = {};
    this.apply({ ...portableDefaults, ...this.cache.values, ...this.cache.pending });
    this.save();
  }

  private save() {
    if (!this.identity || !this.cacheValid) return;
    try { this.deps.writeCache(this.identity, this.cache); }
    catch (error) { this.deps.report(error); }
  }

  changed(patch: PortablePatch) {
    if (this.applying || !this.token) return;
    const valid = parsePortable(patch);
    if (!valid) { this.deps.report(new Error("Invalid local settings change")); return; }
    if (!this.identity) {
      this.staged = { ...this.staged, ...valid };
      return;
    }
    this.cache.values = { ...this.cache.values, ...valid };
    this.cache.pending = { ...this.cache.pending, ...valid };
    this.save();
    if (this.ready) void this.retry();
  }

  refresh() {
    if (this.running) return;
    this.ready = false;
    void this.retry();
  }

  async retry() {
    const token = this.token;
    const generation = this.generation;
    if (!token || this.running || !this.current(generation, token)) return;
    this.running = true;
    try {
      if (!this.ready) {
        const identity = await this.deps.getIdentity(token);
        if (!this.current(generation, token)) return;
        if (!identity) throw new Error("Invalid session identity");
        if (this.identity !== identity) this.useIdentity(identity);
        const remote = parseResponse(await this.deps.getSettings(token));
        if (!this.current(generation, token)) return;
        this.cache.values = { ...this.cache.values, ...remote, ...this.cache.pending };
        this.apply(this.cache.values);
        this.cacheValid = true;
        this.save();
        this.ready = true;
      }
      while (Object.keys(this.cache.pending).length) {
        const sent = { ...this.cache.pending };
        const response = parseResponse(await this.deps.patchSettings(token, sent));
        if (!this.current(generation, token)) return;
        // A successful HTTP status alone is not proof the server saved the patch.
        for (const [key, value] of Object.entries(sent)) {
          if (response[key as keyof PortablePatch] !== value) throw new Error("Settings update was not acknowledged");
        }
        for (const [key, value] of Object.entries(sent)) {
          const setting = key as keyof PortablePatch;
          if (this.cache.pending[setting] === value) delete this.cache.pending[setting];
        }
        this.save();
      }
    } catch (error) {
      if (this.current(generation, token)) this.deps.report(error);
    } finally {
      if (this.current(generation, token)) this.running = false;
    }
  }
}
