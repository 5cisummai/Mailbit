import { expect, test } from "bun:test";
import { sanitizeComposeHtml } from "../src/services/compose-html";
import { listMessages, loadDraft, saveDraft, type Mailbox } from "../src/services/mail";

test("Gmail lists and updates drafts by stable draft ID", async () => {
  const originalFetch = globalThis.fetch;
  const row = { providerId: "google" } as Mailbox;
  const content = { to: [], cc: ["copy@example.com"], bcc: ["blind@example.com"], subject: "Notes", body: "In progress" };
  const message = { id: "message-before-update", payload: { mimeType: "text/plain", headers: [
    { name: "Subject", value: "Notes" }, { name: "Cc", value: "copy@example.com" }, { name: "Bcc", value: "blind@example.com" },
  ] } };
  const calls: string[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname.split("/me/")[1];
    calls.push(`${init?.method} ${path}`);
    if (path === "drafts" && init?.method === "GET") return Response.json({ drafts: [{ id: "draft-id", message }] });
    if (path === "messages/message-before-update") return Response.json(message);
    if (init?.method === "GET") return Response.json({ message });
    const raw = Buffer.from(JSON.parse(String(init?.body)).message.raw, "base64url").toString();
    expect(raw).toContain("Cc: copy@example.com\r\n");
    expect(raw).toContain("Bcc: blind@example.com\r\n");
    return Response.json({ id: "draft-id", message: { id: "message-after-update" } });
  }) as typeof fetch;
  try {
    expect((await listMessages(row, "token", 10, undefined, "drafts")).messages[0]?.id).toBe("draft-id");
    expect(await loadDraft(row, "token", "draft-id")).toMatchObject({ subject: "Notes", cc: "copy@example.com", bcc: "blind@example.com", editable: true });
    await expect(saveDraft(row, "token", { to: [], subject: "Old client", body: "" }, "draft-id")).rejects.toThrow("preserve its original content");
    expect(await saveDraft(row, "token", content)).toEqual({ id: "draft-id" });
    expect(await saveDraft(row, "token", content, "draft-id")).toEqual({ id: "draft-id" });
    await saveDraft(row, "token", { ...content, to: ["a@example.com"] }, "draft-id", "send-token");
    expect(calls.filter((call) => !call.startsWith("GET"))).toEqual(["POST drafts", "PUT drafts/draft-id", "POST drafts/send"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Outlook only updates and sends messages that are drafts", async () => {
  const originalFetch = globalThis.fetch;
  const row = { providerId: "microsoft" } as Mailbox;
  const calls: string[] = [];
  const html = "<p><strong>Hello</strong></p>";
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname;
    calls.push(`${init?.method} ${path}`);
    if (init?.method === "GET") return Response.json({
      isDraft: path.endsWith("/draft-id"),
      body: { contentType: "HTML", content: `<html><body>${html}</body></html>` },
      ccRecipients: [{ emailAddress: { address: "copy@example.com" } }],
      bccRecipients: [{ emailAddress: { address: "blind@example.com" } }],
    });
    if (init?.method === "PATCH") expect(JSON.parse(String(init.body))).toMatchObject({
      body: { contentType: "HTML", content: html },
      ccRecipients: [],
      bccRecipients: [{ emailAddress: { address: "blind@example.com" } }],
    });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  const content = { to: ["a@example.com"], cc: [], bcc: ["blind@example.com"], subject: "", body: "Hello", html };
  try {
    await expect(saveDraft(row, "token", content, "sent-message")).rejects.toThrow("Draft not found");
    expect(await loadDraft(row, "token", "draft-id")).toMatchObject({ editable: true, html, cc: "copy@example.com", bcc: "blind@example.com" });
    await saveDraft(row, "token", content, "draft-id", "send-token");
    expect(calls.filter((call) => !call.startsWith("GET"))).toEqual([
      "PATCH /v1.0/me/messages/draft-id",
      "POST /v1.0/me/messages/draft-id/send",
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("editing a Gmail draft retains its file bytes and encodes Unicode names", async () => {
  const originalFetch = globalThis.fetch;
  const row = { providerId: "google" } as Mailbox;
  const bytes = Buffer.from([0, 255, 17]);
  const html = "<p><strong>Formatted body</strong></p>";
  const message = {
    id: "provider-message",
    payload: {
      mimeType: "multipart/mixed",
      parts: [
        { mimeType: "multipart/alternative", parts: [
          { mimeType: "text/plain", body: { data: Buffer.from("Old body").toString("base64url") } },
          { mimeType: "text/html", body: { data: Buffer.from(html).toString("base64url") } },
        ] },
        { mimeType: "application/octet-stream", filename: "résumé.pdf", body: { size: 3, attachmentId: "provider-file" } },
      ],
    },
  };
  let mime = "";
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname;
    if (path.endsWith("/attachments/provider-file")) return Response.json({ data: bytes.toString("base64url") });
    if (path.endsWith("/messages/provider-message")) return Response.json(message);
    if (init?.method === "GET") return Response.json({ message });
    mime = Buffer.from(JSON.parse(String(init?.body)).message.raw, "base64url").toString();
    return Response.json({ id: "draft-id" });
  }) as typeof fetch;
  try {
    expect(await loadDraft(row, "token", "draft-id")).toMatchObject({
      editable: true, html, attachments: [{ id: "provider-message:0.1", name: "résumé.pdf", size: 3 }],
    });
    await expect(saveDraft(row, "token", {
      to: [], subject: "", body: "New body", html, retained: ["older-message:0.1"],
    }, "draft-id")).rejects.toThrow("draft attachments changed");
    await saveDraft(row, "token", { to: [], subject: "", body: "New body", html }, "draft-id");
    expect(mime).toContain("multipart/mixed");
    expect(mime).toContain("multipart/alternative");
    expect(mime).toContain(Buffer.from(html).toString("base64"));
    expect(mime).toContain("r%C3%A9sum%C3%A9.pdf");
    expect(mime).toContain(bytes.toString("base64"));
    await saveDraft(row, "token", { to: [], subject: "", body: "New body", html, retained: [] }, "draft-id");
    expect(mime).not.toContain("multipart/mixed");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Outlook finishes a large attachment upload before sending its draft", async () => {
  const originalFetch = globalThis.fetch;
  const row = { providerId: "microsoft" } as Mailbox;
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    calls.push(`${init?.method} ${url.pathname}`);
    if (url.hostname === "outlook.office.com") {
      expect(new Headers(init?.headers).has("Authorization")).toBe(false);
      return new Response(null, {
        status: 201, headers: { Location: "https://outlook.office.com/api/v2.0/Messages('draft')/Attachments('new-file')" },
      });
    }
    if (url.pathname.endsWith("/createUploadSession")) {
      return Response.json({ uploadUrl: "https://outlook.office.com/upload" });
    }
    if (init?.method === "GET") return Response.json({ isDraft: true, body: { contentType: "Text", content: "" } });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    await saveDraft(row, "read-write", {
      to: ["a@example.com"], subject: "Files", body: "",
      files: [{ name: "large.pdf", bytes: Buffer.alloc(3 * 1024 * 1024) }],
    }, "draft", "send");
    expect(calls.slice(-3)).toEqual([
      "POST /v1.0/me/messages/draft/attachments/createUploadSession", "PUT /upload", "POST /v1.0/me/messages/draft/send",
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("compose HTML keeps supported formatting and strips unsafe content", () => {
  expect(sanitizeComposeHtml('<p><strong>Hello</strong><img src="https://example.com/image"><a href="https://example.com">safe</a><script>hidden</script></p>'))
    .toBe('<p><strong>Hello</strong><a href="https://example.com">safe</a></p>');
});
