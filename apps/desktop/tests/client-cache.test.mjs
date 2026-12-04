import assert from "node:assert/strict";
import { test } from "node:test";
import { ClientCache } from "../src/lib/client-cache.ts";

test("shares an in-flight load and supports a forced refresh without dropping the snapshot", async () => {
  const cache = new ClientCache();
  let calls = 0;
  const load = async () => ++calls;
  assert.deepEqual(await Promise.all([cache.read("inbox", 60_000, load), cache.read("inbox", 60_000, load)]), [1, 1]);
  assert.equal(await cache.read("inbox", 60_000, load), 1);
  const refresh = cache.read("inbox", 0, load);
  assert.equal(cache.peek("inbox", 60_000).value, 1);
  assert.equal(await refresh, 2);
});

test("failed refresh leaves the previous snapshot available and can be retried", async () => {
  const cache = new ClientCache();
  await cache.read("photo", 60_000, async () => ({ photo: null }));
  await assert.rejects(cache.read("photo", 0, async () => { throw new Error("offline"); }), /offline/);
  assert.deepEqual(cache.peek("photo", 60_000).value, { photo: null });
  assert.equal(await cache.read("photo", 0, async () => "new photo"), "new photo");
});

test("a read started before a mutation cannot replace the updated page", async () => {
  const cache = new ClientCache();
  await cache.read("inbox", 60_000, async () => "unread");
  let complete;
  const olderRead = cache.read("inbox", 0, () => new Promise((resolve) => { complete = resolve; }));
  await Promise.resolve();
  cache.update((key) => key === "inbox", () => "read");
  const freshRead = cache.read("inbox", 0, async () => "read");
  complete("unread");
  assert.equal(await olderRead, "read");
  assert.equal(await freshRead, "read");
  assert.equal(cache.peek("inbox", 60_000).value, "read");
});

test("mail requests reuse sender photos, reconcile writes, and isolate sessions", async () => {
  const { peekRequest, request, requestSenderPhoto } = await import("../src/lib/api.ts");
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const originalSessionStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { getItem: () => null } });
  let token = "account-a";
  const calls = [];
  const inbox = "/v1/mailboxes/mailbox/messages?limit=30&folder=inbox&view=1";
  const olderPage = inbox + "&cursor=next";
  const message = "/v1/mailboxes/mailbox/messages/message";
  const detail = message + "?view=1";
  const signal = new AbortController().signal;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => token },
  });
  globalThis.fetch = async (url, { headers, method }) => {
    const path = new URL(url).pathname;
    calls.push({ path, method, authorization: headers.get("Authorization") });
    if (method === "PATCH") return new Response(null, { status: 204 });
    if (path.endsWith("/sender-photo")) return Response.json({ photo: "avatar" });
    return Response.json({ messages: [{ id: "message", unread: true }] });
  };
  try {
    await request(inbox);
    await request(inbox);
    assert.equal(calls.length, 1);
    await request(message, { method: "PATCH", body: JSON.stringify({ action: "read" }) });
    assert.equal((await request(inbox)).messages[0].unread, false);
    assert.equal(calls.length, 2);

    await Promise.all([
      requestSenderPhoto("mailbox", "one", "Sender@example.com", signal),
      requestSenderPhoto("mailbox", "two", "sender@example.com", signal),
    ]);
    assert.equal(calls.filter(({ path }) => path.endsWith("/sender-photo")).length, 1);

    await request(olderPage);
    await request(detail);
    now += 60_001;
    assert.equal(peekRequest(inbox), undefined);
    assert.ok(peekRequest(olderPage));
    await request(inbox, { cache: "reload" });
    assert.ok(peekRequest(inbox));
    const beforeManualRefresh = calls.length;
    await request(inbox, { cache: "reload" });
    assert.equal(calls.length, beforeManualRefresh + 1);

    now += 4 * 60_000;
    assert.equal(peekRequest(olderPage), undefined);
    await request(olderPage);
    now += 11 * 60_000;
    assert.ok(peekRequest(detail));
    await request(inbox);
    await request(olderPage);
    await request(message, { method: "PATCH", body: JSON.stringify({ action: "archive" }) });
    assert.equal(peekRequest(inbox), undefined);
    assert.equal(peekRequest(olderPage), undefined);
    assert.equal(peekRequest(detail), undefined);
    await request(inbox);
    token = "account-b";
    assert.equal(peekRequest(inbox), undefined);
    await request(inbox);
    assert.equal(calls.at(-1).authorization, "Bearer account-b");
    token = null;
    assert.equal(peekRequest(inbox), undefined);
  } finally {
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
    if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
    else delete globalThis.localStorage;
    if (originalSessionStorage) Object.defineProperty(globalThis, "sessionStorage", originalSessionStorage);
    else delete globalThis.sessionStorage;
  }
});


test("session persists after relaunch and sign-out clears it", async () => {
  const { getSessionToken, hasSession, restoreReaderSession, signOut } = await import("../src/lib/api.ts");
  const originals = Object.fromEntries(["localStorage", "sessionStorage", "window", "fetch"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const storage = () => {
    const values = new Map();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
  };
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage() });
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: storage() });
    Object.defineProperty(globalThis, "window", { configurable: true, value: { dispatchEvent() {} } });
    globalThis.sessionStorage.setItem("mailbit.session", "legacy-token");
    assert.equal(getSessionToken(), "legacy-token");
    assert.equal(globalThis.sessionStorage.getItem("mailbit.session"), null);
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: storage() });
    assert.equal(hasSession(), true);
    assert.equal(getSessionToken(), "legacy-token");
    restoreReaderSession("new-token");
    globalThis.fetch = async () => Response.json({ success: true });
    await signOut();
    assert.equal(hasSession(), false);
  } finally {
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test("the desktop app migrates the session to the credential store and signs out while offline", async () => {
  const { getSessionToken, initializeSession, signOut } = await import("../src/lib/api.ts");
  const originals = Object.fromEntries(
    ["isTauri", "navigator", "window", "localStorage", "sessionStorage", "fetch"]
      .map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  );
  const legacy = new Map([["mailbit.session", "old-session"]]);
  let saved = null;
  let storeAvailable = true;
  let canSave = true;
  const globals = {
    isTauri: true,
    navigator: { platform: "MacIntel" },
    window: {
      dispatchEvent() {},
      __TAURI_INTERNALS__: {
        async invoke(command, { action, token }) {
          assert.equal(command, "session_credentials");
          if (!storeAvailable) throw new Error("No Secret Service");
          if (action === "save") {
            if (!canSave) throw new Error("Write failed");
            saved = token;
          }
          if (action === "delete") saved = null;
          return saved;
        },
      },
    },
    localStorage: { getItem: (key) => legacy.get(key), removeItem: (key) => legacy.delete(key) },
    sessionStorage: { getItem: () => null, removeItem() {} },
    fetch: async () => { throw new Error("offline"); },
  };
  try {
    for (const [key, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, key, { configurable: true, value });
    }
    await initializeSession();
    assert.equal(saved, "old-session");
    assert.equal(legacy.size, 0);
    await initializeSession();
    assert.equal(getSessionToken(), "old-session");
    await signOut();
    assert.equal(saved, null);
    assert.equal(getSessionToken(), null);
    storeAvailable = false;
    legacy.set("mailbit.session", "pending-migration");
    await assert.rejects(initializeSession(), /credential store/);
    assert.equal(getSessionToken(), null);
    storeAvailable = true;
    canSave = false;
    await assert.rejects(initializeSession(), /credential store/);
    assert.equal(getSessionToken(), null);
    assert.equal(legacy.get("mailbit.session"), "pending-migration");
  } finally {
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
