import assert from "node:assert/strict";
import { test } from "node:test";
import { createReadTracker } from "../src/lib/components/mail/read-tracker.ts";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

test("coalesces requests by mailbox and message, and tracks successful reads", async () => {
  const tracker = createReadTracker();
  const initial = tracker.snapshot();
  const response = deferred();
  let calls = 0;
  const send = () => { calls++; return response.promise; };
  const first = tracker.markRead("mailbox-a", "message", send);
  const duplicate = tracker.markRead("mailbox-a", "message", send);
  const otherMailbox = tracker.markRead("mailbox-b", "message", async () => {});

  assert.equal(first, duplicate);
  await otherMailbox;
  assert.equal(calls, 1);
  assert.equal(tracker.wasReadSince("mailbox-a", "message", initial), false);
  response.resolve();
  await first;
  assert.equal(tracker.wasReadSince("mailbox-a", "message", initial), true);
  assert.equal(tracker.wasReadSince("mailbox-b", "message", initial), true);
  assert.equal(tracker.wasReadSince("mailbox-a", "message", tracker.snapshot()), false);
});

test("failed requests do not record a read and can be retried", async () => {
  const tracker = createReadTracker();
  const initial = tracker.snapshot();
  await assert.rejects(tracker.markRead("mailbox", "message", async () => {
    throw new Error("offline");
  }), /offline/);
  assert.equal(tracker.wasReadSince("mailbox", "message", initial), false);
  await tracker.markRead("mailbox", "message", async () => {});
  assert.equal(tracker.wasReadSince("mailbox", "message", initial), true);
});

test("identifiers with delimiters do not collide", async () => {
  const tracker = createReadTracker();
  const initial = tracker.snapshot();
  await tracker.markRead("a", "b,c", async () => {});
  assert.equal(tracker.wasReadSince("a,b", "c", initial), false);
});
