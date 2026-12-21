import assert from "node:assert/strict";
import { test } from "node:test";
import {
  availableActionKinds,
  normalizeActions,
  summarizeAction,
  summarizeCondition,
  summarizeRule,
} from "../src/lib/components/mail/rules.ts";

test("summarizeCondition describes each kind", () => {
  assert.equal(summarizeCondition({ kind: "senderIs", value: "a@example.com" }), "Sender is a@example.com");
  assert.equal(summarizeCondition({ kind: "senderDomainIs", value: "example.com" }), "Sender domain is example.com");
  assert.equal(summarizeCondition({ kind: "subjectContains", value: "invoice" }), "Subject contains “invoice”");
});

test("summarizeAction describes each kind", () => {
  assert.equal(summarizeAction({ kind: "email.categorize", category: "Primary" }), "Categorize as Primary");
  assert.equal(summarizeAction({ kind: "email.markRead" }), "Mark as read");
  assert.equal(summarizeAction({ kind: "email.archive" }), "Archive");
});

test("summarizeRule joins conditions and actions", () => {
  assert.equal(
    summarizeRule({
      version: 1,
      trigger: "email.received",
      conditions: [
        { kind: "senderDomainIs", value: "example.com" },
        { kind: "subjectContains", value: "invoice" },
      ],
      actions: [
        { kind: "email.categorize", category: "Finance" },
        { kind: "email.archive" },
      ],
    }),
    "When Sender domain is example.com and Subject contains “invoice”, then Categorize as Finance, then Archive",
  );
});

test("availableActionKinds excludes selected kinds except the current row", () => {
  assert.deepEqual(
    availableActionKinds(["email.categorize", "email.markRead"]),
    ["email.archive"],
  );
  assert.deepEqual(
    availableActionKinds(["email.categorize", "email.markRead"], 1),
    ["email.markRead", "email.archive"],
  );
});

test("normalizeActions dedupes and keeps archive last", () => {
  assert.deepEqual(
    normalizeActions([
      { kind: "email.archive" },
      { kind: "email.categorize" },
      { kind: "email.markRead" },
      { kind: "email.categorize" },
    ]),
    [
      { kind: "email.categorize" },
      { kind: "email.markRead" },
      { kind: "email.archive" },
    ],
  );
});
