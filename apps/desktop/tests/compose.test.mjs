import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildForwardDraft,
  buildReplyDraft,
  emailPattern,
  extractEmail,
  parseAddressToken,
  parseRecipients,
  prefixedSubject,
  replyAddress,
  serializeRecipientChips,
  splitRecipientValue,
  validateCompose,
} from "../src/lib/components/mail/compose.ts";
import { buildCorrespondentIndex, filterCorrespondents } from "../src/lib/components/mail/correspondent-index.ts";

const message = {
  id: "1",
  sender: "Ann Example <ann@example.com>",
  senderEmail: "ann@example.com",
  to: ["me@example.com"],
  subject: "Lunch plans",
  preview: "Preview text",
  receivedAt: new Date("2026-03-04T15:30:00Z"),
  unread: false,
};

test("emailPattern matches server rules", () => {
  assert.ok(emailPattern.test("a.b+c@example.co"));
  assert.ok(!emailPattern.test("no-at-sign"));
  assert.ok(!emailPattern.test("a b@example.com"));
  assert.ok(!emailPattern.test("a@example"));
});

test("parseRecipients splits on commas and semicolons and drops empties", () => {
  assert.deepEqual(parseRecipients(" a@x.com, b@y.com;; c@z.com ,"), ["a@x.com", "b@y.com", "c@z.com"]);
  assert.deepEqual(parseRecipients("  "), []);
});

test("extractEmail reads bare and bracketed addresses", () => {
  assert.equal(extractEmail("a@x.com"), "a@x.com");
  assert.equal(extractEmail("  Ann Example <ann@x.com> "), "ann@x.com");
  assert.equal(extractEmail('"Doe" <d@x.com>'), "d@x.com");
  assert.equal(extractEmail("Ann <not-an-email>"), null);
  assert.equal(extractEmail("just a name"), null);
  assert.equal(extractEmail(""), null);
});

test("replyAddress prefers reply-to, then sender email, then the sender header", () => {
  assert.equal(replyAddress({ sender: "A <a@x.com>", senderEmail: "s@x.com", replyTo: ["Bob <bob@y.com>"] }), "bob@y.com");
  assert.equal(replyAddress({ sender: "A <a@x.com>", senderEmail: "s@x.com", replyTo: [] }), "s@x.com");
  assert.equal(replyAddress({ sender: "A <a@x.com>", senderEmail: null }), "a@x.com");
  assert.equal(replyAddress({ sender: "A <a@x.com>", senderEmail: "bad", replyTo: ["bad"] }), "a@x.com");
  assert.equal(replyAddress({ sender: "No address" }), "");
});

test("prefixedSubject adds Re:/Fwd: only when missing", () => {
  assert.equal(prefixedSubject("Hello", "reply"), "Re: Hello");
  assert.equal(prefixedSubject("RE: Hello", "reply"), "RE: Hello");
  assert.equal(prefixedSubject("re:Hello", "reply"), "re:Hello");
  assert.equal(prefixedSubject("Hello", "forward"), "Fwd: Hello");
  assert.equal(prefixedSubject("fwd: Hello", "forward"), "fwd: Hello");
  assert.equal(prefixedSubject("FW: Hello", "forward"), "FW: Hello");
  assert.equal(prefixedSubject("Re: Hello", "forward"), "Fwd: Re: Hello");
  assert.equal(prefixedSubject("", "reply"), "Re:");
});

test("buildReplyDraft addresses the sender and quotes the body", () => {
  const draft = buildReplyDraft({ ...message, body: "Line one\r\n\r\nLine two\n" });
  assert.equal(draft.to, "ann@example.com");
  assert.equal(draft.subject, "Re: Lunch plans");
  assert.ok(draft.body.startsWith("\n\nOn "));
  assert.ok(draft.body.includes("Ann Example <ann@example.com> wrote:\n> Line one\n>\n> Line two"));
  assert.ok(!draft.body.endsWith("\n"));
});

test("buildReplyDraft prefers plainBody, then body, then preview", () => {
  assert.ok(buildReplyDraft({ ...message, body: "Body" }, "Plain").body.endsWith("> Plain"));
  assert.ok(buildReplyDraft({ ...message, body: "Body" }).body.endsWith("> Body"));
  assert.ok(buildReplyDraft(message).body.endsWith("> Preview text"));
});

test("buildForwardDraft has no recipient and includes a forwarded header", () => {
  const draft = buildForwardDraft({ ...message, body: "Original body" });
  assert.equal(draft.to, "");
  assert.equal(draft.subject, "Fwd: Lunch plans");
  assert.ok(draft.body.startsWith("\n\n---------- Forwarded message ----------\nFrom: Ann Example <ann@example.com>\n"));
  assert.ok(draft.body.includes("Subject: Lunch plans\nTo: me@example.com\n\nOriginal body"));
  assert.ok(!draft.body.includes("> Original body"));
});

test("validateCompose accepts valid drafts and normalizes recipients", () => {
  assert.deepEqual(validateCompose({ to: "a@x.com", subject: "Hi", body: "Hello" }), { ok: true, recipients: ["a@x.com"] });
  assert.deepEqual(
    validateCompose({ to: "a@x.com; Ann <b@y.com>, A@X.com", subject: "", body: "" }),
    { ok: true, recipients: ["a@x.com", "b@y.com"] },
  );
  assert.equal(validateCompose({ to: "a@x.com", subject: "s".repeat(250), body: "b".repeat(100_000) }).ok, true);
});

test("validateCompose rejects invalid drafts", () => {
  const invalid = (draft) => {
    const result = validateCompose({ to: "a@x.com", subject: "Hi", body: "Hello", ...draft });
    assert.equal(result.ok, false);
    return result.message;
  };
  assert.match(invalid({ to: "" }), /at least one recipient/i);
  assert.match(invalid({ to: " , ; " }), /at least one recipient/i);
  assert.match(invalid({ to: "a@x.com, nope" }), /nope/);
  assert.match(invalid({ to: "a@x.com b@y.com" }), /valid email/);
  assert.match(invalid({ to: `${"a".repeat(250)}@x.com` }), /too long/);
  const many = Array.from({ length: 26 }, (_, i) => `u${i}@x.com`).join(", ");
  assert.match(invalid({ to: many }), /at most 25/);
  assert.match(invalid({ subject: "s".repeat(251) }), /250/);
  assert.match(invalid({ subject: "line\nbreak" }), /control/i);
  assert.match(invalid({ subject: "tab\there" }), /control/i);
  assert.match(invalid({ body: "b".repeat(100_001) }), /100,000/);
});

test("parseAddressToken and splitRecipientValue keep confirmed chips separate from draft text", () => {
  assert.deepEqual(parseAddressToken("Ann <a@x.com>"), { name: "Ann", email: "a@x.com" });
  assert.equal(parseAddressToken("not-an-email"), null);
  assert.deepEqual(splitRecipientValue("Ann <a@x.com>, bob"), {
    chips: [{ name: "Ann", email: "a@x.com" }],
    draft: "bob",
  });
  assert.equal(serializeRecipientChips([{ name: "Ann", email: "a@x.com" }], "bob"), "Ann <a@x.com>, bob");
  assert.equal(serializeRecipientChips([{ email: "a@x.com" }]), "a@x.com");
});

test("buildCorrespondentIndex ranks loaded message people and filterCorrespondents matches", () => {
  const people = buildCorrespondentIndex([
    {
      ...message,
      sender: "Ann",
      senderEmail: "ann@example.com",
      to: ["me@example.com"],
      cc: ["cc@example.com"],
      replyTo: ["reply@example.com"],
      receivedAt: new Date("2026-01-02T00:00:00Z"),
    },
    {
      ...message,
      id: "2",
      sender: "Ann Example <ann@example.com>",
      senderEmail: "ann@example.com",
      to: undefined,
      cc: undefined,
      replyTo: undefined,
      receivedAt: new Date("2026-01-03T00:00:00Z"),
    },
  ], ["me@example.com"]);
  assert.deepEqual(people.map(({ email, name, count }) => ({ email, name, count })), [
    { email: "ann@example.com", name: "Ann Example", count: 2 },
    { email: "cc@example.com", name: undefined, count: 1 },
    { email: "reply@example.com", name: undefined, count: 1 },
  ]);
  assert.deepEqual(filterCorrespondents(people, "ann").map((person) => person.email), ["ann@example.com"]);
  assert.deepEqual(filterCorrespondents(people, "cc", ["cc@example.com"]), []);
});
