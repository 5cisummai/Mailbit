import { describe, expect, test } from "bun:test";
import { gmailHasAttachments } from "../src/services/mail-attachments";

describe("Gmail attachment detection", () => {
  test("finds attachments in nested MIME parts", () => {
    expect(gmailHasAttachments({ parts: [{ parts: [{ filename: "report.pdf" }] }] })).toBe(true);
    expect(gmailHasAttachments({ parts: [{ headers: [{ name: "Content-Disposition", value: "attachment" }] }] })).toBe(true);
  });

  test("does not mistake inline images or ordinary messages for attachments", () => {
    expect(gmailHasAttachments({ parts: [{ filename: "logo.png", headers: [{ name: "Content-Disposition", value: "inline; filename=logo.png" }] }] })).toBe(false);
    expect(gmailHasAttachments({ parts: [{ filename: "logo.png", headers: [{ name: "Content-ID", value: "<logo>" }] }] })).toBe(false);
    expect(gmailHasAttachments({ parts: [{ headers: [{ name: "Content-Type", value: "text/plain" }] }] })).toBe(false);
  });
});
