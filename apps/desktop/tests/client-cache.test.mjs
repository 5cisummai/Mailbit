import assert from "node:assert/strict";
import { test } from "node:test";
import { ClientCache } from "../src/lib/client-cache.ts";
import { messagePagePath } from "../src/lib/components/mail/message-query.ts";

test("mail page keys canonicalize labels and isolate mailbox, view, category and cursor", () => {
  const baseline = messagePagePath("a", "all", 1, { labels: ["b", "a"], category: "primary" });
  assert.equal(baseline, messagePagePath("a", "all", 1, { labels: ["a", "b", "a"], category: "primary" }));
  for (const path of [
    messagePagePath("b", "all", 1, { labels: ["a", "b"], category: "primary" }),
    messagePagePath("a", "inbox", 1, { labels: ["a", "b"], category: "primary" }),
    messagePagePath("a", "all", 2, { labels: ["a", "b"], category: "primary" }),
    messagePagePath("a", "all", 1, { labels: ["a", "b"], category: "updates" }),
    messagePagePath("a", "all", 1, { labels: ["a", "b"], category: "primary", cursor: "next" }),
  ]) assert.notEqual(path, baseline);
});

test("a fresh label revisit does not wait for another tab or refetch", async () => {
  const cache = new ClientCache();
  const primary = messagePagePath("a", "all", 1, { category: "primary" });
  const updates = messagePagePath("a", "all", 1, { category: "updates" });
  let requests = 0;
  const loadPrimary = async () => ++requests;
  const first = await cache.read(primary, 60_000, loadPrimary);
  let complete;
  const pending = cache.read(updates, 60_000, () => new Promise((resolve) => { complete = resolve; }));
  assert.equal(await cache.read(primary, 60_000, loadPrimary), first);
  assert.equal(requests, 1);
  complete("updates");
  await pending;
});

test("attachment reads share bytes, isolate callers and discard disconnected flights", async () => {
  const { invalidateMailboxAccounts, readAttachmentBytes } = await import("../src/lib/api.ts");
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => "attachment-session" } });
  try {
    let loads = 0;
    let finish;
    const read = (token, signal) => {
      assert.equal(token, "attachment-session");
      loads++;
      return new Promise((resolve, reject) => {
        finish = resolve;
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    };
    const controller = new AbortController();
    const abandoned = readAttachmentBytes("a/message/file", 10, read, controller.signal);
    const shared = readAttachmentBytes("a/message/file", 10, read);
    const aborted = assert.rejects(abandoned, { name: "AbortError" });
    controller.abort();
    await aborted;
    assert.equal(loads, 1);
    finish(new Blob(["old"]));
    assert.equal(await (await shared).text(), "old");
    assert.equal(await (await readAttachmentBytes("a/message/file", 10, read)).text(), "old");
    const pending = readAttachmentBytes("b/message/file", 10, read);
    const disconnected = assert.rejects(pending, { name: "AbortError" });
    invalidateMailboxAccounts();
    await disconnected;
    assert.equal(await (await readAttachmentBytes("a/message/file", 10, async () => new Blob(["new"]))).text(), "new");
  } finally {
    invalidateMailboxAccounts();
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});

test("attachment payload reuse is opt-in for mutable content and skips oversized files", async () => {
  const { invalidateMailboxAccounts } = await import("../src/lib/api.ts");
  const { fetchAttachment } = await import("../src/lib/mail-attachments.ts");
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const originalFetch = globalThis.fetch;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => "download-session" } });
  let downloads = 0;
  globalThis.fetch = async () => new Response(String(++downloads));
  const path = "/v1/mailboxes/a/messages/one/attachments";
  const file = { id: "one", kind: "inline", size: 12 };
  try {
    assert.equal(await (await fetchAttachment(path, file)).text(), "1");
    assert.equal(await (await fetchAttachment(path, file)).text(), "1");
    assert.equal(await (await fetchAttachment(path, file, undefined, false)).text(), "2");
    assert.equal(await (await fetchAttachment(path, file, undefined, false)).text(), "3");
    assert.equal(await (await fetchAttachment(path, { ...file, size: 2 * 1024 * 1024 })).text(), "4");
    assert.equal(await (await fetchAttachment(path, { ...file, size: 2 * 1024 * 1024 })).text(), "5");
  } finally {
    invalidateMailboxAccounts();
    globalThis.fetch = originalFetch;
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});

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
  const { peekRequest, peekSenderPhoto, request, requestSenderPhoto } = await import("../src/lib/api.ts");
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const originalSessionStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { getItem: () => null } });
  let token = "account-a";
  const calls = [];
  let photoAvailable = true;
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
    if (path.endsWith("/sender-photo")) return Response.json({ photo: photoAvailable ? "avatar" : null });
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
    photoAvailable = false;
    assert.equal((await requestSenderPhoto("other", "one", "sender@example.com", signal)).photo, null);
    assert.equal(peekSenderPhoto("other", "one", "sender@example.com"), undefined);
    photoAvailable = true;
    assert.equal((await requestSenderPhoto("other", "one", "sender@example.com", signal)).photo, "avatar");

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
