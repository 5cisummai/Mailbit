import assert from "node:assert/strict";
import { test } from "node:test";
import { emailLinkUrl, emailTextParts } from "../src/lib/email-links.ts";

test("email links require explicit absolute HTTP(S) URLs", () => {
  assert.equal(emailLinkUrl("https://example.com/path?q=1"), "https://example.com/path?q=1");
  assert.equal(emailLinkUrl("HTTP://example.com"), "http://example.com/");
  for (const value of [
    null, "", "/relative", "//example.com", "#section", "mailto:a@example.com",
    "javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd",
    "https:///example.com", "https://example.com\\@evil.com",
    "https://user:pass@example.com", "https://example.com/\npath", "https://",
  ]) {
    assert.equal(emailLinkUrl(value), undefined, String(value));
  }
});

test("plain-text links preserve quoted text and punctuation", () => {
  assert.deepEqual(emailTextParts("> See (https://example.com/a(b)).\nhttps://user:secret@example.com"), [
    { text: "> See (" },
    { text: "https://example.com/a(b)", url: "https://example.com/a(b)" },
    { text: ").\nhttps://user:secret@example.com" },
  ]);
});
