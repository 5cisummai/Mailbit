import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePortable, portableDefaults } from "../src/lib/settings/portable.ts";
import { SettingsSync } from "../src/lib/settings/sync.ts";

const tick = () => new Promise((resolve) => setImmediate(resolve));
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
function fixture() {
  const state = {
    token: "a", identity: "alice", remote: {}, caches: new Map(),
    applied: {}, patches: [], errors: [], getFailure: null, patchFailure: null,
  };
  const sync = new SettingsSync({
    getToken: () => state.token,
    getIdentity: async () => state.identity,
    getSettings: async () => {
      if (state.getFailure) throw state.getFailure;
      return { settings: structuredClone(state.remote) };
    },
    patchSettings: async (_token, patch) => {
      state.patches.push(structuredClone(patch));
      if (state.patchFailure) throw state.patchFailure;
      Object.assign(state.remote, patch);
      return { settings: structuredClone(state.remote) };
    },
    readCache: (id) => structuredClone(state.caches.get(id) ?? null),
    writeCache: (id, cache) => state.caches.set(id, structuredClone(cache)),
    apply: (settings) => { Object.assign(state.applied, settings); sync.changed(settings); },
    report: (error) => state.errors.push(error),
  });
  return { state, sync };
}

test("validates exactly the backend portable allowlist", () => {
  assert.deepEqual(parsePortable({ appearance: "dark", plainTextReading: true }), { appearance: "dark", plainTextReading: true });
  for (const invalid of [{ mailListView: "full" }, { remoteImages: "proxy" }, { appearance: "black" }, { mailListLabels: "true" }, [], null]) {
    assert.equal(parsePortable(invalid), null);
  }
});

test("hydrates without a write loop and preserves absent account values", async () => {
  const { state, sync } = fixture();
  state.caches.set("alice", { values: { markRead: "manual" }, pending: {} });
  state.remote = { appearance: "dark" };
  sync.switchSession("a");
  await tick();
  assert.equal(state.applied.appearance, "dark");
  assert.equal(state.applied.markRead, "manual");
  assert.deepEqual(state.patches, []);
  sync.changed({ mailListLabels: true });
  await tick();
  assert.deepEqual(state.patches, [{ mailListLabels: true }]);
  assert.deepEqual(state.caches.get("alice").pending, {});
});

test("offline changes persist and are sent only after successful hydration", async () => {
  const { state, sync } = fixture();
  state.getFailure = new Error("offline");
  sync.switchSession("a");
  await tick();
  sync.changed({ appearance: "light" });
  assert.deepEqual(state.caches.get("alice").pending, { appearance: "light" });
  assert.deepEqual(state.patches, []);
  state.getFailure = null;
  state.remote = { appearance: "dark", markRead: "manual" };
  await sync.retry();
  assert.equal(state.applied.appearance, "light");
  assert.equal(state.applied.markRead, "manual");
  assert.deepEqual(state.patches, [{ appearance: "light" }]);
});

test("refresh pulls updates made on another device without writing them back", async () => {
  const { state, sync } = fixture();
  sync.switchSession("a");
  await tick();
  state.remote = { primaryColor: "teal" };
  sync.refresh();
  await tick();
  assert.equal(state.applied.primaryColor, "teal");
  assert.deepEqual(state.patches, []);
});

test("a verified cached identity restores its own offline preferences after restart", async () => {
  const { state, sync } = fixture();
  state.caches.set("alice", { values: { appearance: "dark" }, pending: { appearance: "dark" } });
  state.getFailure = new Error("offline");
  sync.switchSession("a", "alice");
  assert.equal(state.applied.appearance, "dark");
  await tick();
  assert.deepEqual(state.patches, []);
  state.token = null;
  sync.switchSession(null);
  assert.equal(state.applied.appearance, "system");
});

test("a corrupt cache is not overwritten while the server is unavailable", async () => {
  const { state, sync } = fixture();
  const broken = { values: { appearance: "bad" }, pending: {} };
  state.caches.set("alice", broken);
  state.getFailure = new Error("offline");
  sync.switchSession("a", "alice");
  sync.changed({ appearance: "dark" });
  await tick();
  assert.deepEqual(state.caches.get("alice"), broken);
  assert.ok(state.errors.length);
});

test("malformed server data and failed writes do not discard pending edits", async () => {
  const { state, sync } = fixture();
  state.remote = { appearance: "invalid" };
  sync.switchSession("a");
  await tick();
  sync.changed({ appearance: "dark" });
  await sync.retry();
  assert.deepEqual(state.patches, []);
  assert.deepEqual(state.caches.get("alice").pending, { appearance: "dark" });
  assert.equal(state.applied.appearance, portableDefaults.appearance);
  assert.ok(state.errors.length);
  state.remote = {};
  state.patchFailure = new Error("offline");
  await sync.retry();
  assert.deepEqual(state.caches.get("alice").pending, { appearance: "dark" });
  state.patchFailure = null;
  await sync.retry();
  assert.deepEqual(state.caches.get("alice").pending, {});
});

test("late hydration cannot cross accounts", async () => {
  const pending = deferred();
  const { state } = fixture();
  state.caches.set("alice", { values: { primaryColor: "rose" }, pending: {} });
  state.caches.set("bob", { values: { primaryColor: "blue" }, pending: {} });
  let first = true;
  const deps = {
    getToken: () => state.token,
    getIdentity: async () => first ? "alice" : "bob",
    getSettings: async () => {
      if (first) { first = false; return pending.promise; }
      return { settings: {} };
    },
    patchSettings: async (_token, patch) => { state.patches.push(patch); return { settings: patch }; },
    readCache: (id) => state.caches.get(id),
    writeCache: (id, cache) => state.caches.set(id, structuredClone(cache)),
    apply: (values) => Object.assign(state.applied, values),
    report: (error) => state.errors.push(error),
  };
  const isolated = new SettingsSync(deps);
  isolated.switchSession("a");
  await tick();
  assert.equal(state.applied.primaryColor, "rose");
  state.token = "b";
  isolated.switchSession("b");
  await tick();
  assert.equal(state.applied.primaryColor, "blue");
  pending.resolve({ settings: { primaryColor: "green" } });
  await tick();
  assert.equal(state.applied.primaryColor, "blue");
  assert.deepEqual(state.patches, []);
});

test("edits made during hydration win over the fetched value", async () => {
  const result = deferred();
  const { state } = fixture();
  const sync = new SettingsSync({
    getToken: () => state.token,
    getIdentity: async () => "alice",
    getSettings: () => result.promise,
    patchSettings: async (_token, patch) => {
      state.patches.push(structuredClone(patch));
      return { settings: patch };
    },
    readCache: () => null,
    writeCache: (id, cache) => state.caches.set(id, structuredClone(cache)),
    apply: (values) => Object.assign(state.applied, values),
    report: (error) => state.errors.push(error),
  });
  sync.switchSession("a");
  await tick();
  sync.changed({ appearance: "light" });
  result.resolve({ settings: { appearance: "dark" } });
  await tick();
  assert.equal(state.applied.appearance, "light");
  assert.deepEqual(state.patches, [{ appearance: "light" }]);
});

test("an unacknowledged PATCH stays pending for retry", async () => {
  const { state } = fixture();
  const sync = new SettingsSync({
    getToken: () => state.token,
    getIdentity: async () => "alice",
    getSettings: async () => ({ settings: {} }),
    patchSettings: async () => ({ settings: {} }),
    readCache: () => null,
    writeCache: (id, cache) => state.caches.set(id, structuredClone(cache)),
    apply: () => {},
    report: (error) => state.errors.push(error),
  });
  sync.switchSession("a");
  await tick();
  sync.changed({ appearance: "dark" });
  await tick();
  assert.deepEqual(state.caches.get("alice").pending, { appearance: "dark" });
  assert.equal(state.errors.length, 1);
});

test("changes during an in-flight patch are not dropped", async () => {
  const firstPatch = deferred();
  const { state } = fixture();
  const patches = [];
  const sync = new SettingsSync({
    getToken: () => state.token,
    getIdentity: async () => "alice",
    getSettings: async () => ({ settings: {} }),
    patchSettings: async (_token, patch) => {
      patches.push(structuredClone(patch));
      return patches.length === 1 ? firstPatch.promise : { settings: patch };
    },
    readCache: () => null,
    writeCache: (id, cache) => state.caches.set(id, structuredClone(cache)),
    apply: () => {},
    report: (error) => state.errors.push(error),
  });
  sync.switchSession("a");
  await tick();
  sync.changed({ appearance: "dark" });
  sync.changed({ appearance: "light", markRead: "manual" });
  firstPatch.resolve({ settings: { appearance: "dark" } });
  await tick();
  assert.deepEqual(patches, [{ appearance: "dark" }, { appearance: "light", markRead: "manual" }]);
  assert.deepEqual(state.caches.get("alice").pending, {});
});
