import { expect, test } from "bun:test";
import { listMessages, loadDraft, saveDraft, type Mailbox } from "../src/services/mail";

test("Gmail lists and updates drafts by stable draft ID", async () => {
  const originalFetch = globalThis.fetch;
  const row = { providerId: "google" } as Mailbox;
  const content = { to: [], subject: "Notes", body: "In progress" };
  const message = { id: "message-before-update", payload: { mimeType: "text/plain", headers: [{ name: "Subject", value: "Notes" }] } };
  const calls: string[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname.split("/me/")[1];
    calls.push(`${init?.method} ${path}`);
    if (path === "drafts" && init?.method === "GET") return Response.json({ drafts: [{ id: "draft-id", message }] });
    if (path === "messages/message-before-update") return Response.json(message);
    if (init?.method === "GET") return Response.json({ message });
    return Response.json({ id: "draft-id", message: { id: "message-after-update" } });
  }) as typeof fetch;
  try {
    expect((await listMessages(row, "token", 10, undefined, "drafts")).messages[0]?.id).toBe("draft-id");
    expect(await loadDraft(row, "token", "draft-id")).toMatchObject({ subject: "Notes", editable: true });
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
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname;
    calls.push(`${init?.method} ${path}`);
    if (init?.method === "GET") return Response.json({ isDraft: path.endsWith("/draft-id"), body: { contentType: "Text", content: "" } });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  const content = { to: ["a@example.com"], subject: "", body: "Hello" };
  try {
    await expect(saveDraft(row, "token", content, "sent-message")).rejects.toThrow("Draft not found");
    await saveDraft(row, "token", content, "draft-id", "send-token");
    expect(calls.filter((call) => !call.startsWith("GET"))).toEqual([
      "PATCH /v1.0/me/messages/draft-id",
      "POST /v1.0/me/messages/draft-id/send",
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
