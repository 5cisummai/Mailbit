import { createMailbitAgent } from "../src/services/agent-service";
import { ruleConfig, runIncomingEmailRule } from "../src/services/rule-runner";
import { invokeCapability } from "../src/services/capabilities";
import { embeddingInputs, enqueueMailEmbeddings } from "../src/services/semantic-mail";
import { readPayload, removePayloads, savePayload } from "../src/services/categorization-payloads";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import app from "../src/app";
import { db, sql as pg } from "../src/db/client";
import { account, user } from "../src/db/auth-schema";
import { mailEmbeddingChunk, mailEmbeddingJob, userSettings, categorizationBackfill, categorizationItem, categorizationMailbox, categorizationOverride } from "../src/db/app-schema";
import { beginCategorization, categoryResults, categorySnapshot, enqueue, runBackfillOnce, runCategorizationOnce, stopCategorization } from "../src/services/categorization-jobs";
import { taxonomyVersion, type Category } from "../src/services/categorization";
import { createImageHandler } from "../../remote-proxy/src/index";
import { createTestSession } from "./session";

let userId = "";
let sessionToken = "";
const googleId = crypto.randomUUID();
const microsoftId = crypto.randomUUID();
const originalFetch = globalThis.fetch;
const ruleProviderWrites: unknown[] = [];

beforeAll(async () => {
  const result = await createTestSession({ name: "Mailbox Test" });
  userId = result.user.id;
  sessionToken = result.token;
  await db.insert(account).values([
    { id: googleId, accountId: "own-private-provider-id", userId, providerId: "google", accessToken: "test-google-token", refreshToken: "own-private-refresh-token", idToken: "own-private-id-token", accessTokenExpiresAt: new Date(Date.now() + 60_000), scope: "https://www.googleapis.com/auth/gmail.readonly" },
    { id: microsoftId, accountId: crypto.randomUUID(), userId, providerId: "microsoft", accessToken: "test-graph-token", accessTokenExpiresAt: new Date(Date.now() + 60_000), scope: "Mail.Read" },
  ]);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname === "gmail.googleapis.com") {
      if (new Headers(init?.headers).get("authorization") !== "Bearer test-google-token") throw new Error("Wrong Gmail token");
      if (url.pathname.endsWith("/messages/older-invoice/attachments/body-part")) {
        return Response.json({ data: Buffer.from("<p>Invoice total: <strong>$125</strong></p>").toString("base64url") });
      }
      if (url.pathname.endsWith("/messages/m1/attachments/attachment-1")) {
        return Response.json({ data: Buffer.from([0, 255, 17]).toString("base64url") });
      }
      if (url.pathname.endsWith("/profile")) return Response.json({ emailAddress: "gmail-owner@example.test" });
      if (url.pathname.endsWith("/labels")) {
        return Response.json({ labels: [{ id: "Label_1", name: "Projects", type: "user" }, { id: "INBOX", name: "INBOX", type: "system" }] });
      }
      if (url.pathname.endsWith("/messages") && !url.pathname.includes("/messages/")) {
        const label = url.searchParams.get("labelIds");
        const query = url.searchParams.get("q");
        if (query === "old invoice") return Response.json({ messages: [{ id: "older-invoice" }] });
        const id = query === "in:archive" ? "a1" : label === "SENT" ? "s1" : label === "STARRED" ? "star1" : !label && !query ? "all1" : "m1";
        return Response.json({ messages: [{ id }], nextPageToken: label === "INBOX" ? "next" : null });
      }
      if (url.pathname.endsWith("/messages/rule-message/modify")) {
        ruleProviderWrites.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 204 });
      }
      if (url.pathname.endsWith("/modify") || url.pathname.endsWith("/trash")) return new Response(null, { status: 204 });
      const id = url.pathname.split("/").pop()!;
      return Response.json({ id, internalDate: "1700000000000", snippet: "Hello", labelIds: id === "star1" ? ["STARRED", "UNREAD"] : ["UNREAD", "Label_1"], payload: { headers: [{ name: "From", value: "LinkedIn <messages-noreply@linkedin.com>" }, { name: "To", value: "You <you@example.com>" }, { name: "Subject", value: id === "s1" ? "Sent test" : "Test" }], mimeType: "multipart/mixed", parts: [id === "older-invoice" ? { mimeType: "text/html", body: { attachmentId: "body-part" } } : { mimeType: "text/plain", body: { data: Buffer.from("Message body").toString("base64url") } }, { filename: "report.pdf", mimeType: "application/pdf", body: { attachmentId: "attachment-1" } }] } });
    }
    if (url.hostname === "graph.microsoft.com") {
      if (new Headers(init?.headers).get("authorization") !== "Bearer test-graph-token") throw new Error("Wrong Graph token");
      if (url.pathname === "/v1.0/me") return Response.json({ mail: "graph-owner@example.test" });
      if (url.pathname === "/v1.0/me/messages/g1/attachments") {
        if (url.searchParams.get("$select")?.split(",").includes("contentId")) {
          return Response.json({ error: { code: "BadRequest" } }, { status: 400 });
        }
        return Response.json({ value: [
          { "@odata.type": "#microsoft.graph.fileAttachment", id: "document", name: "report.pdf", size: 10, isInline: false },
          { "@odata.type": "microsoft.graph.fileAttachment", id: "inline-file", name: "logo.png", size: 5, isInline: true },
        ] });
      }
      if (url.pathname === "/v1.0/me/messages/g1/attachments/inline-file") {
        return Response.json({ "@odata.type": "#microsoft.graph.fileAttachment", contentId: "<logo@example.test>" });
      }
      if (url.pathname === "/v1.0/me/mailFolders/archive") return Response.json({ id: "graph-archive" });
      if (url.pathname.endsWith("/masterCategories")) return Response.json({ value: [{ displayName: "Projects" }] });
      if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
      const folder = url.pathname.match(/\/mailFolders\/([^/]+)\/messages$/)?.[1];
      const allMail = url.pathname === "/v1.0/me/messages";
      if (folder === "inbox" && url.searchParams.get("$top") === "1") {
        const skip = Number(url.searchParams.get("$skip"));
        const categories = [[], ["Other"], [], ["Projects"], ["Billing"]][skip];
        const nextLink = skip < 4 ? `https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$skip=${skip + 1}` : undefined;
        return Response.json({ value: [{ id: `g-filter-${skip}`, receivedDateTime: "2025-01-01T00:00:00Z", categories }], "@odata.nextLink": nextLink });
      }
      if (allMail && url.searchParams.get("$search") === '"old invoice"') {
        return Response.json({ value: [{ id: "older-outlook-invoice", subject: "Old invoice" }] });
      }
      const starred = allMail && url.searchParams.get("$filter") === "flag/flagStatus eq 'flagged'";
      const id = folder === "sentitems" ? "g-sent" : folder === "archive" ? "g-archive" : starred ? "g-starred" : allMail ? "g-all" : "g1";
      const message = { id, parentFolderId: "graph-archive", subject: "Graph test", from: { emailAddress: { name: "Sender", address: "sender@example.com" } }, toRecipients: [{ emailAddress: { name: "Recipient", address: "recipient@example.com" } }], receivedDateTime: "2025-01-01T00:00:00Z", isRead: true, hasAttachments: true, bodyPreview: "Preview", body: { contentType: "text", content: "Graph body" }, flag: { flagStatus: starred ? "flagged" : "notFlagged" }, categories: ["Projects"] };
      return Response.json(folder || allMail ? { value: [message] } : message);
    }
    throw new Error(`Unexpected network call: ${url.hostname}`);
  }) as typeof fetch;
});
afterAll(async () => {
  globalThis.fetch = originalFetch;
  if (userId) await db.delete(user).where(eq(user.id, userId));
});
const headers = () => ({ authorization: `Bearer ${sessionToken}`, origin: "http://localhost:1420" });

test("capability reads return metadata and archive state on both providers", async () => {
  const context = { userId, headers: new Headers(headers()), hasGrant: () => true };
  for (const [mailboxId, id, address, isRead] of [
    [googleId, "m1", "messages-noreply@linkedin.com", false],
    [microsoftId, "g1", "sender@example.com", true],
  ] as const) {
    const message = await invokeCapability({ ...context, mailboxId }, "email.get", [id]);
    expect(message).toEqual({
      id, threadId: id, from: { address }, isRead, isArchived: true,
      subject: mailboxId === googleId ? "Test" : "Graph test",
    });
  }
});

test("capability dispatch fails closed for invalid input, grants, ownership and deferred actions", async () => {
  const context = { userId, mailboxId: googleId, headers: new Headers(headers()), hasGrant: () => true };
  await expect(invokeCapability(context, "email.archive", [123])).rejects.toThrow();
  await expect(invokeCapability({ ...context, hasGrant: (grant) => grant === "email.get" }, "email.get", ["m1"]))
    .rejects.toMatchObject({ status: 403 });
  await expect(invokeCapability({ ...context, userId: crypto.randomUUID() }, "email.archive", ["m1"]))
    .rejects.toMatchObject({ status: 404 });
  await expect(invokeCapability(context, "email.archive", ["m1"])).rejects.toMatchObject({ status: 403 });
  await expect(invokeCapability(context, "notify.send", [{ title: "Test", body: "Test" }]))
    .rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" });
  await expect(invokeCapability(context, "email.createDraft", [{ to: [], subject: "", body: "", replyTo: "m1" }]))
    .rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" });
});

test("agent code reads selected message content through the mailbox capability grants", async () => {
  const readSubject = { code: 'async () => (await mailbit.email.get(selection.emailIds[0])).subject' };
  const options = { toolCallId: "agent-code", messages: [], context: {} };
  const scope = { mailboxId: googleId, selectedEmailIds: ["m1"], hasGrant: () => true };
  const run = createMailbitAgent("test/model", userId, scope).tools.run_code.execute!;
  expect(await run(readSubject, options)).toEqual({ result: "Test" });

  const denied = createMailbitAgent("test/model", userId, {
    ...scope, hasGrant: (grant) => grant === "email.read" || grant === "email.read.metadata",
  }).tools.run_code.execute!;
  expect(await denied(readSubject, options)).toHaveProperty("error");
  const foreign = createMailbitAgent("test/model", crypto.randomUUID(), scope).tools.run_code.execute!;
  expect(await foreign(readSubject, options)).toHaveProperty("error");
});

test("agent keyword search uses the authorized mailbox without a selection", async () => {
  const query = { code: 'async () => (await mailbit.email.search("old invoice")).map(({ id }) => id)' };
  const options = { toolCallId: "agent-search", messages: [], context: {} };
  const scope = { mailboxId: googleId, selectedEmailIds: [], hasGrant: () => true };
  const activity: import("../src/db/app-schema").AgentActivity[] = [];
  const run = createMailbitAgent("test/model", userId, scope, (event) => activity.push(event)).tools.run_code.execute!;
  expect(await run(query, options)).toEqual({ result: ["older-invoice"] });
  expect(activity).toMatchObject([
    { action: "code", status: "running", code: query.code },
    { action: "search", status: "running", query: "old invoice" },
    {
      action: "search", status: "done", query: "old invoice", count: 1,
      preview: [{ subject: "Test", sender: "messages-noreply@linkedin.com" }],
    },
    { action: "code", status: "done", code: query.code },
  ]);

  expect(await run({ code: `async () => {
    const [match] = await mailbit.email.search("old invoice");
    const email = await mailbit.email.read(match.id);
    return { date: match.receivedAt, body: email.body, hasAttachments: email.hasAttachments };
  }` }, options)).toEqual({
    result: { date: "2023-11-14T22:13:20.000Z", body: "Invoice total: $125", hasAttachments: true },
  });
  expect(activity.at(-2)).toMatchObject({
    action: "read", status: "done",
    preview: [{ receivedAt: "2023-11-14T22:13:20.000Z", snippet: "Invoice total: $125" }],
  });

  const denied = createMailbitAgent("test/model", userId, {
    ...scope, hasGrant: (grant) => grant === "email.search",
  }).tools.run_code.execute!;
  expect(await denied(query, options)).toEqual({ error: "The mail provider denied access. Check the mailbox connection." });
  expect(await run({ code: 'async () => mailbit.email.search(" ")' }, options)).toEqual({ error: "Invalid mail tool arguments. Search requires a query of 2 to 250 characters." });
  const outlook = { userId, mailboxId: microsoftId, headers: new Headers(headers()), hasGrant: () => true };
  expect(await invokeCapability(outlook, "email.search", ["old invoice"])).toMatchObject([
    { id: "older-outlook-invoice", subject: "Old invoice", receivedAt: null },
  ]);
  expect(await invokeCapability(outlook, "email.read", ["g1"])).toMatchObject({
    subject: "Graph test", receivedAt: "2025-01-01T00:00:00.000Z", body: "Graph body",
  });
});

test("rules reject executable fields, unsupported actions and caller-controlled targets", () => {
  const config = {
    version: 1, trigger: "email.received",
    conditions: [{ kind: "subjectContains", value: "invoice" }],
    actions: [{ kind: "email.archive" }],
  };
  expect(ruleConfig.safeParse(config).success).toBe(true);
  expect(ruleConfig.safeParse({ ...config, script: "fetch('https://example.com')" }).success).toBe(false);
  expect(ruleConfig.safeParse({ ...config, actions: [{ kind: "email.archive", emailId: "other" }] }).success).toBe(false);
  expect(ruleConfig.safeParse({ ...config, actions: [{ kind: "notify.send" }] }).success).toBe(false);
  expect(ruleConfig.safeParse({ ...config, conditions: [] }).success).toBe(false);
});

test("rules use the event mailbox, match exact domains, and execute real actions in order", async () => {
  const readOnly = "https://www.googleapis.com/auth/gmail.readonly";
  await db.update(account).set({ scope: "https://www.googleapis.com/auth/gmail.modify" }).where(eq(account.id, googleId));
  try {
    const event = {
      type: "email.received" as const, userId, mailboxId: googleId,
      email: { id: "rule-message", threadId: "rule-thread", from: { address: "sender@EXAMPLE.com" }, subject: "New Invoice" },
    };
    const rule = {
      userId, mailboxId: googleId, hasGrant: () => true, isActive: async () => true,
      config: {
        version: 1, trigger: "email.received",
        conditions: [{ kind: "senderDomainIs", value: "example.com" }, { kind: "subjectContains", value: "invoice" }],
        actions: [{ kind: "email.markRead" }, { kind: "email.archive" }],
      },
    };
    expect(await runIncomingEmailRule(rule, { ...event, mailboxId: microsoftId })).toMatchObject({ status: "skipped", reason: "scope" });
    const otherSender = { ...event.email, from: { address: "sender@example.com.other.test" } };
    expect(await runIncomingEmailRule(rule, { ...event, email: otherSender })).toMatchObject({ status: "skipped", reason: "conditions" });
    expect(await runIncomingEmailRule({ ...rule, isActive: async () => false }, event)).toMatchObject({ status: "stopped", reason: "inactive" });
    expect(ruleProviderWrites).toEqual([]);

    expect(await runIncomingEmailRule({ ...rule, hasGrant: (grant) => grant !== "email.archive" }, event))
      .toEqual({ status: "failed", action: "email.archive", completed: ["email.markRead"] });
    expect(await runIncomingEmailRule(rule, event))
      .toEqual({ status: "completed", completed: ["email.markRead", "email.archive"] });
    expect(ruleProviderWrites).toEqual([
      { removeLabelIds: ["UNREAD"] }, { removeLabelIds: ["UNREAD"] }, { removeLabelIds: ["INBOX"] },
    ]);
  } finally {
    await db.update(account).set({ scope: readOnly }).where(eq(account.id, googleId));
  }
});

test("authenticated mailbox rule API creates, lists and disables owned rules", async () => {
  const previous = process.env.CATEGORIZATION_INCOMING_SYNC;
  process.env.CATEGORIZATION_INCOMING_SYNC = "true";
  try {
    const url = `/v1/mailboxes/${googleId}/rules`;
    const config = {
      version: 1, trigger: "email.received",
      conditions: [{ kind: "subjectContains", value: "invoice" }],
      actions: [{ kind: "email.categorize", category: "Primary" }],
    };
    const request = { method: "POST", body: JSON.stringify(config) };
    expect((await app.request(url, request)).status).toBe(401);
    const res = await app.request(url, { ...request, headers: headers() });
    expect(res.status).toBe(201);
    const { id } = await res.json();
    expect(await (await app.request(url, { headers: headers() })).json()).toMatchObject([{ id, enabled: true }]);
    expect(await (await app.request(`${url}/${id}/runs`, { headers: headers() })).json()).toEqual([]);
    expect((await app.request(`/v1/mailboxes/${microsoftId}/rules/${id}`, { method: "DELETE", headers: headers() })).status).toBe(404);
    expect((await app.request(`${url}/${id}`, { method: "DELETE", headers: headers() })).status).toBe(204);
    expect(await (await app.request(url, { headers: headers() })).json()).toMatchObject([{ id, enabled: false }]);
  } finally {
    if (previous === undefined) delete process.env.CATEGORIZATION_INCOMING_SYNC;
    else process.env.CATEGORIZATION_INCOMING_SYNC = previous;
  }
});

test("compose capabilities are served before the mailbox ID route", async () => {
  const response = await app.request("/v1/mailboxes/compose-capabilities", { headers: headers() });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ richText: true, ccBcc: true });
});

test("mailbox search uses the provider index for Gmail and Outlook", async () => {
  for (const [mailboxId, messageId] of [[googleId, "older-invoice"], [microsoftId, "older-outlook-invoice"]]) {
    const response = await app.request(`/v1/mailboxes/${mailboxId}/messages/search?q=old%20invoice`, { headers: headers() });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ messages: [{ id: messageId }] });
  }

  const invalid = await app.request(`/v1/mailboxes/${googleId}/messages/search?q=a`, { headers: headers() });
  expect(invalid.status).toBe(400);
});

test("semantic search uses a separate request and clears the index on opt-out", async () => {
  const keys = ["MAIL_SEMANTIC_SEARCH", "AI_GATEWAY_API_KEY", "AI_EMBEDDING_MAX_MICROS"] as const;
  const previous = keys.map((key) => process.env[key]);
  process.env.MAIL_SEMANTIC_SEARCH = "true";
  process.env.AI_GATEWAY_API_KEY = "fixture-only";
  process.env.AI_EMBEDDING_MAX_MICROS = "1000";
  const providerFetch = globalThis.fetch;
  let embeddingCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (!url.pathname.endsWith("/embedding-model")) return providerFetch(input, init);
    embeddingCalls++;
    expect(JSON.parse(String(init?.body))).toMatchObject({
      values: ["old invoice"], dimensions: 512,
      providerOptions: { gateway: { zeroDataRetention: true, disallowPromptTraining: true, only: ["openai"] } },
    });
    return Response.json({
      embeddings: [Array(512).fill(1)], usage: { tokens: 2 },
      providerMetadata: { gateway: { cost: "0.000001" } },
    });
  }) as typeof fetch;
  const path = "/v1/settings/semantic-search";
  const set = (enabled: boolean) => app.request(path, {
    method: "PUT",
    headers: { ...headers(), "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  try {
    await enqueueMailEmbeddings(googleId, [{ id: "indexed-message" }], true);
    expect(await db.select().from(mailEmbeddingJob).where(eq(mailEmbeddingJob.mailboxId, googleId))).toHaveLength(0);
    expect((await set(true)).status).toBe(200);
    await enqueueMailEmbeddings(googleId, [{ id: "indexed-message" }], true);
    await enqueueMailEmbeddings(googleId, [{ id: "indexed-message" }], false);
    const [job] = await db.select().from(mailEmbeddingJob).where(eq(mailEmbeddingJob.mailboxId, googleId));
    expect(job).toMatchObject({ messageId: "indexed-message", incoming: true });
    await db.insert(mailEmbeddingChunk).values({
      mailboxId: googleId, messageId: job.messageId, position: 0, embedding: Array(512).fill(1),
    });
    const results = await app.request(`/v1/mailboxes/${googleId}/messages/search?q=old%20invoice`, { headers: headers() });
    expect(results.status).toBe(200);
    expect((await results.json()).messages.map(({ id }: { id: string }) => id)).toEqual(["older-invoice"]);
    expect(embeddingCalls).toBe(0);
    const semantic = await app.request(`/v1/mailboxes/${googleId}/messages/search?q=old%20invoice&mode=semantic`, { headers: headers() });
    expect(semantic.status).toBe(200);
    expect((await semantic.json()).messages.map(({ id }: { id: string }) => id)).toEqual(["indexed-message"]);
    expect(embeddingCalls).toBe(1);
    expect((await set(false)).status).toBe(200);
    expect(await db.select().from(mailEmbeddingJob).where(eq(mailEmbeddingJob.mailboxId, googleId))).toHaveLength(0);
    expect(await db.select().from(mailEmbeddingChunk).where(eq(mailEmbeddingChunk.mailboxId, googleId))).toHaveLength(0);
    const [settings] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
    expect(settings.semanticSearchGeneration).toBeNull();
  } finally {
    await set(false);
    globalThis.fetch = providerFetch;
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
});

test("embedding inputs retain later body content and omit quoted replies", () => {
  const chunks = embeddingInputs({
    subject: "Project update", sender: "Alex",
    body: `${"Project detail ".repeat(500)}\n\nThe venue has moved.\n\nOn Tuesday Alex wrote:\n> The old venue.`,
  });
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.every((text) => text.startsWith("Subject: Project update\nFrom: Alex"))).toBe(true);
  expect(chunks.join(" ")).toContain("The venue has moved.");
  expect(chunks.join(" ")).not.toContain("The old venue.");
});

test("Outlook lists files and resolves inline content IDs without selecting a file-only field on the list", async () => {
  const response = await app.request(`/v1/mailboxes/${microsoftId}/messages/g1/attachments`, { headers: headers() });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ attachments: [
    { id: "document", kind: "file" },
    { id: "inline-file", kind: "inline", contentId: "logo@example.test" },
  ] });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

test("attachment download is authenticated, private, and scoped to the message", async () => {
  const path = `/v1/mailboxes/${googleId}/messages/m1/attachments`;
  expect((await app.request(path)).status).toBe(401);
  const manifest = await app.request(path, { headers: headers() });
  expect(manifest.status).toBe(200);
  expect(await manifest.json()).toEqual({
    attachments: [{ id: "m1:0.1", name: "report.pdf", size: 0, mediaType: "application/pdf", kind: "file" }],
  });
  const response = await app.request(path + "/m1%3A0.1", { headers: headers() });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-disposition")).toBe("attachment");
  expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([0, 255, 17]);
  expect((await app.request(path + "/m2%3A0.1", { headers: headers() })).status).toBe(404);
  expect((await app.request(path.replace(googleId, crypto.randomUUID()), { headers: headers() })).status).toBe(404);
});

test("debug reset drops results and queued payloads while preserving saved views", async () => {
  const path = `/v1/mailboxes/${googleId}/categorization`;
  try {
    await beginCategorization(googleId);
    const viewResponse = await app.request(path + "/views", { headers: headers() });
    const savedViews = await viewResponse.json();
    await db.insert(categorizationOverride).values([
      { mailboxId: googleId, version: 1, messageId: "manual", category: "primary" },
    ]);
    await enqueue(googleId, [{ id: "pending", sender: "S", subject: "S", preview: "P" }]);
    const pending = await db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, googleId));
    expect(pending.length).toBeGreaterThan(0);
    await db.insert(categorizationItem).values({ mailboxId: googleId, version: 1, messageId: "complete", category: "primary", expiresAt: new Date() });
    const response = await app.request(path + "/results", { method: "DELETE", headers: headers() });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ enabled: false, completed: 0, pending: 0, failed: 0 });
    expect(await db.select().from(categorizationOverride).where(eq(categorizationOverride.mailboxId, googleId))).toEqual([]);
    expect(await db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, googleId))).toEqual([]);
    expect(await readPayload(pending[0]!.payloadId!)).toBeNull();
    expect(await (await app.request(path + "/views", { headers: headers() })).json()).toEqual(savedViews);
    expect((await app.request(path + "/results", { method: "DELETE" })).status).toBe(401);
  } finally {
    await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
  }
});

test("manual categories are authenticated, validated, mailbox-scoped and durable", async () => {
  const otherUserId = crypto.randomUUID();
  const otherMailboxId = crypto.randomUUID();
  await db.insert(user).values({ id: otherUserId, name: "Other", email: `${otherUserId}@example.test` });
  await db.insert(account).values({ id: otherMailboxId, accountId: otherMailboxId, userId: otherUserId, providerId: "google" });
  const path = `/v1/mailboxes/${googleId}/messages/m1/category`;
  const put = (body: string, token = true, target = path, contentType = "application/json") => app.request(target, {
    method: "PUT", headers: { ...(token ? headers() : {}), "content-type": contentType }, body,
  });
  try {
    expect((await put('{"category":"primary"}', false)).status).toBe(401);
    expect((await put('{"category":"primary"}', true, `/v1/mailboxes/${otherMailboxId}/messages/m1/category`)).status).toBe(404);
    for (const body of ["null", "[]", "{}", "{", '{"category":"primary"}', '{"category":"__proto__","version":1}', '{"category":null,"version":1}', '{"category":"primary","version":1,"extra":1}', '{"category":"primary","version":0}', '{"category":"primary","version":"1"}']) {
      expect((await put(body)).status).toBe(400);
    }
    expect((await put('{"category":"primary"}', true, path, "text/plain")).status).toBe(415);
    expect((await put(JSON.stringify({ category: "x".repeat(5000) }))).status).toBe(413);
    expect((await put('{"category":"primary"}', true, `/v1/mailboxes/${googleId}/messages/${"x".repeat(513)}/category`)).status).toBe(400);
    for (const category of ["primary", "updates", "promotions", "newsletters", "uncategorized"]) {
      const response = await put(JSON.stringify({ category, version: 1 }));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ category, version: 1 });
    }
    expect(await categoryResults(googleId, ["m1"])).toEqual(new Map([["m1", "uncategorized"]]));
    expect(await categoryResults(microsoftId, ["m1"])).toEqual(new Map());
    expect((await (await app.request(`/v1/mailboxes/${googleId}/messages`, { headers: headers() })).json() as any).messages[0].category).toBe("uncategorized");
    expect((await (await app.request(`/v1/mailboxes/${googleId}/messages/m1`, { headers: headers() })).json() as any).message.category).toBe("uncategorized");
    const batch = await app.request(`/v1/mailboxes/${googleId}/messages/batch-get`, {
      method: "POST", headers: { ...headers(), "content-type": "application/json" }, body: '{"ids":["m1"]}',
    });
    expect((await batch.json() as any).results[0].message.category).toBe("uncategorized");
    expect((await put('{"category":"newsletters","version":1}', true, `/v1/mailboxes/${googleId}/messages/all1/category`)).status).toBe(200);
    expect((await (await app.request(`/v1/mailboxes/${googleId}/messages?folder=all`, { headers: headers() })).json() as any).messages[0].category).toBe("newsletters");
    const nativeLabel = (id: string, category: string) =>
      app.request(`/v1/mailboxes/${id}/messages?folder=all&category=${category}`, { headers: headers() });
    const newsletterPage = await nativeLabel(googleId, "newsletters");
    expect(newsletterPage.status).toBe(200);
    expect((await newsletterPage.json()).messages).toMatchObject([{ id: "all1", category: "newsletters" }]);
    expect((await (await nativeLabel(googleId, "primary")).json()).messages).toEqual([]);
    expect((await (await nativeLabel(microsoftId, "newsletters")).json()).messages).toEqual([]);
    expect((await nativeLabel(googleId, "invalid")).status).toBe(400);
    await beginCategorization(googleId);
    await enqueue(googleId, [{ id: "m1", sender: "private", subject: "private", preview: "private" }]);
    expect(await db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, googleId))).toEqual([]);
    await db.insert(categorizationItem).values({ mailboxId: googleId, messageId: "previous", version: taxonomyVersion, category: "primary", expiresAt: new Date() });
    expect((await put('{"category":"updates","version":1}', true, `/v1/mailboxes/${googleId}/messages/previous/category`)).status).toBe(200);
    expect(await categoryResults(googleId, ["previous"])).toEqual(new Map([["previous", "updates"]]));
    expect((await (await app.request(`/v1/mailboxes/${googleId}/categorization`, { headers: headers() })).json() as any).completed).toBe(3);
    await stopCategorization(googleId);
    await beginCategorization(googleId);
    expect(await categoryResults(googleId, ["m1"])).toEqual(new Map([["m1", "uncategorized"]]));
    expect(await db.select().from(categorizationOverride).where(eq(categorizationOverride.mailboxId, googleId))).toHaveLength(3);
  } finally {
    await db.delete(user).where(eq(user.id, otherUserId));
    await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
  }
});

test("category-only refresh reads saved results without fetching provider messages", async () => {
  const previousFetch = globalThis.fetch;
  try {
    const requestHeaders = { ...headers(), "content-type": "application/json" };
    const base = `/v1/mailboxes/${googleId}/messages`;
    expect((await app.request(base + "/m1/category", {
      method: "PUT", headers: requestHeaders, body: '{"category":"primary","version":1}',
    })).status).toBe(200);
    let providerCalls = 0;
    globalThis.fetch = (async () => {
      providerCalls++;
      throw new Error("Provider unavailable");
    }) as typeof fetch;
    const response = await app.request(base + "/batch-get?fields=category&view=1", {
      method: "POST", headers: requestHeaders, body: '{"ids":["m1","pending"]}',
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      taxonomy: { version: 1 },
      results: [
        { id: "m1", message: { id: "m1", category: "primary" } },
        { id: "pending", message: { id: "pending" } },
      ],
    });
    expect(providerCalls).toBe(0);
  } finally {
    globalThis.fetch = previousFetch;
    await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
  }
});

test("custom views preserve independent corrections and serialize creation", async () => {
  const path = `/v1/mailboxes/${googleId}/categorization`;
  const custom = [{ id: "work", name: "Work", description: "Work mail" }, { id: "home", name: "Home", description: "Personal mail" }];
  const apply = (version: number, categories = custom) => app.request(`${path}/apply`, {
    method: "POST", headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Group by context", categories, version }),
  });
  try {
    expect((await app.request(`${path}/apply`, { method: "POST" })).status).toBe(401);
    const initial = await (await app.request(path, { headers: headers() })).json() as any;
    expect(initial.taxonomy).toMatchObject({ version: 1, prompt: null });
    expect(initial.taxonomy.categories.map((category: any) => category.id)).toEqual(["primary", "updates", "promotions", "newsletters", "uncategorized"]);
    expect((await app.request(`/v1/mailboxes/${googleId}/messages/m1/category`, {
      method: "PUT", headers: { ...headers(), "content-type": "application/json" }, body: '{"category":"primary","version":1}',
    })).status).toBe(200);
    expect((await apply(1, [{ ...custom[0]!, id: "uncategorized" }, custom[1]!])).status).toBe(400);
    const applied = await apply(1);
    expect(applied.status).toBe(200);
    expect(await applied.json()).toMatchObject({ enabled: true, version: 2, taxonomy: { version: 2, prompt: "Group by context", categories: [...custom, { id: "uncategorized" }] } });
    expect((await apply(1)).status).toBe(409);
    expect(await categoryResults(googleId, ["m1"])).toEqual(new Map());
    expect(await db.select().from(categorizationOverride).where(eq(categorizationOverride.mailboxId, googleId))).toMatchObject([{ messageId: "m1", version: 1, category: "primary" }]);
    const queued = await db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, googleId));
    expect(queued).toEqual([]);
    expect(await db.select().from(categorizationBackfill).where(eq(categorizationBackfill.mailboxId, googleId)))
      .toMatchObject([{ version: 2, discovered: 0, done: false }]);
    const put = (category: string, version = 2) => app.request(`/v1/mailboxes/${googleId}/messages/m1/category`, {
      method: "PUT", headers: { ...headers(), "content-type": "application/json" }, body: JSON.stringify({ category, version }),
    });
    expect((await put("updates", 1)).status).toBe(200);
    expect((await put("primary")).status).toBe(400);
    expect((await put("work")).status).toBe(200);
    expect(await categoryResults(googleId, ["m1"])).toEqual(new Map([["m1", "work"]]));
    const [a, b] = await Promise.all([apply(2), apply(2)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const views = await (await app.request(`${path}/views`, { headers: headers() })).json() as any;
    expect(views.views.map((view: any) => view.version)).toEqual([1, 2, 3, 4]);
    for (const [version, category] of [[1, "updates"], [2, "work"]]) {
      const detail = await (await app.request(`/v1/mailboxes/${googleId}/messages/m1?view=${version}`, { headers: headers() })).json() as any;
      expect(detail.taxonomy.version).toBe(version);
      expect(detail.message.category).toBe(category);
    }
    expect(await categoryResults(googleId, ["m1"])).toEqual(new Map());
    expect(await db.select().from(categorizationOverride).where(eq(categorizationOverride.mailboxId, googleId))).toHaveLength(2);
    const remove = (version: number) => app.request(`${path}/views/${version}`, { method: "DELETE", headers: headers() });
    expect((await remove(1)).status).toBe(400);
    expect((await remove(3)).status).toBe(204);
    expect((await categorySnapshot(googleId, ["m1"], 2)).results).toEqual(new Map([["m1", "work"]]));
    expect((await remove(2)).status).toBe(204);
    expect((await remove(2)).status).toBe(404);
    expect((await categorySnapshot(googleId, ["m1"], 1)).results).toEqual(new Map([["m1", "updates"]]));
    expect(await db.select().from(categorizationOverride).where(eq(categorizationOverride.mailboxId, googleId))).toMatchObject([{ version: 1, category: "updates" }]);
    expect((await apply(4)).status).toBe(200);
    const afterDeletion = await (await app.request(`${path}/views`, { headers: headers() })).json() as any;
    expect(afterDeletion.views.map((view: any) => view.version)).toEqual([1, 4, 5]);
  } finally {
    await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
  }
});

test("proposal endpoint validates and fails closed without activating a taxonomy", async () => {
  const path = `/v1/mailboxes/${googleId}/categorization/propose`;
  const post = (body: string, token = true) => app.request(path, {
    method: "POST", headers: { ...(token ? headers() : {}), "content-type": "application/json" }, body,
  });
  try {
    expect((await post('{"prompt":"sort"}', false)).status).toBe(401);
    for (const body of ["null", "{}", '{"prompt":""}', '{"prompt":"ok","extra":1}', JSON.stringify({ prompt: "x".repeat(2001) })]) {
      expect((await post(body)).status).toBe(400);
    }
    const response = await post('{"prompt":"sort"}');
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ message: "Could not generate a private category proposal." });
    expect((await (await app.request(`/v1/mailboxes/${googleId}/categorization`, { headers: headers() })).json() as any).taxonomy.version).toBe(1);
  } finally {
    await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
  }
});

test("message responses bind categories to the same taxonomy snapshot", async () => {
  const updated = deferred<void>();
  const release = deferred<void>();
  const categories = [{ id: "work", name: "Work", description: "Work" }, { id: "home", name: "Home", description: "Home" }];
  try {
    await beginCategorization(googleId);
    const transition = pg.begin(async (tx) => {
      await tx`select * from categorization_mailbox where mailbox_id = ${googleId} for update`;
      await tx`update categorization_mailbox set version = 2, categories = ${JSON.stringify(categories)}::jsonb, prompt = 'Group' where mailbox_id = ${googleId}`;
      await tx`insert into categorization_view (mailbox_id, version, categories, prompt) values (${googleId}, 2, ${JSON.stringify(categories)}::jsonb, 'Group')`;
      await tx`insert into categorization_override (mailbox_id, message_id, version, category) values (${googleId}, 'm1', 2, 'work')`;
      updated.resolve();
      await release.promise;
    });
    await updated.promise;
    const list = app.request(`/v1/mailboxes/${googleId}/messages`, { headers: headers() });
    release.resolve();
    await transition;
    const page = await (await list).json() as any;
    expect(page.taxonomy).toMatchObject({ version: 2, prompt: "Group" });
    expect(page.taxonomy.categories).toContainEqual(categories[0]);
    expect(page.messages[0].category).toBe("work");
    const detail = await (await app.request(`/v1/mailboxes/${googleId}/messages/m1`, { headers: headers() })).json() as any;
    expect(detail.taxonomy.version).toBe(2);
    expect(detail.message.category).toBe("work");
    const batch = await (await app.request(`/v1/mailboxes/${googleId}/messages/batch-get`, {
      method: "POST", headers: { ...headers(), "content-type": "application/json" }, body: '{"ids":["m1"]}',
    })).json() as any;
    expect(batch.taxonomy.version).toBe(2);
    expect(batch.results[0].message.category).toBe("work");
    const status = await (await app.request(`/v1/mailboxes/${googleId}/categorization`, { headers: headers() })).json() as any;
    expect(status.version).toBe(status.taxonomy.version);
  } finally {
    release.resolve();
    await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
  }
});

test("a correction stays in its original view during concurrent view creation", async () => {
  const updated = deferred<void>();
  const release = deferred<void>();
  const definitions = [{ id: "primary", name: "Different meaning", description: "New definition" }, { id: "home", name: "Home", description: "Home" }];
  try {
    await beginCategorization(googleId);
    const transition = pg.begin(async (tx) => {
      await tx`select * from categorization_mailbox where mailbox_id = ${googleId} for update`;
      await tx`update categorization_mailbox set version = 2, categories = ${JSON.stringify(definitions)}::jsonb where mailbox_id = ${googleId}`;
      await tx`insert into categorization_view (mailbox_id, version, categories, prompt) values (${googleId}, 2, ${JSON.stringify(definitions)}::jsonb, 'Group')`;
      updated.resolve();
      await release.promise;
    });
    await updated.promise;
    const correction = app.request(`/v1/mailboxes/${googleId}/messages/m1/category`, {
      method: "PUT", headers: { ...headers(), "content-type": "application/json" },
      body: '{"category":"primary","version":1}',
    });
    release.resolve();
    await transition;
    expect((await correction).status).toBe(200);
    expect(await db.select().from(categorizationOverride).where(eq(categorizationOverride.mailboxId, googleId))).toMatchObject([{ version: 1, category: "primary" }]);
    expect(await categoryResults(googleId, ["m1"])).toEqual(new Map());
  } finally {
    release.resolve();
    await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
  }
});

for (const outcome of ["success", "failure"] as const) {
  test(`creating a view isolates in-flight ${outcome} to the original view`, async () => {
    const started = deferred<void>();
    const result = deferred<void>();
    const custom = [{ id: "work", name: "Work", description: "Work mail" }, { id: "home", name: "Home", description: "Personal mail" }];
    try {
      await beginCategorization(googleId);
      await enqueue(googleId, [{ id: "m1", sender: "S", subject: "S", preview: "P" }]);
      const work = runCategorizationOnce("test", async () => {
        started.resolve();
        await result.promise;
        if (outcome === "failure") throw new Error("failed");
        return "primary";
      });
      await started.promise;
      const applied = await app.request(`/v1/mailboxes/${googleId}/categorization/apply`, {
        method: "POST", headers: { ...headers(), "content-type": "application/json" },
        body: JSON.stringify({ prompt: "Group mail", categories: custom, version: 1 }),
      });
      expect(applied.status).toBe(200);
      result.resolve();
      await work;
      await runBackfillOnce(async () => "test-google-token");
      await runBackfillOnce(async () => "test-google-token");
      const jobs = await db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, googleId));
      expect(jobs.find((job) => job.version === 2)).toMatchObject({ category: null, attempts: 0 });
      expect(jobs.find((job) => job.version === 1)).toMatchObject(outcome === "success"
        ? { category: "primary", attempts: 0 }
        : { category: null, attempts: 1 });
      let seen: unknown;
      await runCategorizationOnce("test", async (_summary, _model, taxonomy) => { seen = taxonomy; return "work"; });
      expect(seen).toEqual(custom);
      expect(await categoryResults(googleId, ["m1"])).toEqual(new Map([["m1", "work"]]));
    } finally {
      result.resolve();
      await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
    }
  });
}

for (const outcome of ["success", "failure"] as const) {
  test(`manual correction wins over an in-flight worker ${outcome}`, async () => {
    const started = deferred<void>();
    const result = deferred<Category>();
    try {
      await beginCategorization(googleId);
      await enqueue(googleId, [{ id: "race-manual", sender: "private", subject: "private", preview: "private" }]);
      const work = runCategorizationOnce("test", async () => {
        started.resolve();
        const category = await result.promise;
        if (outcome === "failure") throw new Error("model failed");
        return category;
      });
      await started.promise;
      const response = await app.request(`/v1/mailboxes/${googleId}/messages/race-manual/category`, {
        method: "PUT", headers: { ...headers(), "content-type": "application/json" }, body: '{"category":"updates","version":1}',
      });
      expect(response.status).toBe(200);
      result.resolve("primary");
      expect(await work).toBeTrue();
      expect(await categoryResults(googleId, ["race-manual"])).toEqual(new Map([["race-manual", "updates"]]));
      expect(await db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, googleId))).toEqual([]);
      await enqueue(googleId, [{ id: "race-manual", sender: "new", subject: "new", preview: "new" }]);
      expect(await runCategorizationOnce("test")).toBeFalse();
    } finally {
      result.resolve("primary");
      await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
    }
  });
}

test("stopping categorization is authenticated, scoped, idempotent and preserves results", async () => {
  const path = `/v1/mailboxes/${googleId}/categorization`;
  const otherUserId = crypto.randomUUID();
  const otherMailboxId = crypto.randomUUID();
  await db.insert(user).values({ id: otherUserId, name: "Other", email: `${otherUserId}@example.test` });
  await db.insert(account).values({ id: otherMailboxId, accountId: otherMailboxId, userId: otherUserId, providerId: "google" });
  try {
    await beginCategorization(googleId);
    await db.insert(categorizationItem).values([
      { mailboxId: googleId, messageId: "done", version: taxonomyVersion, category: "primary", expiresAt: new Date(Date.now() + 60_000) },
      { mailboxId: googleId, messageId: "pending", version: taxonomyVersion, payloadId: crypto.randomUUID(), lease: "in-flight", expiresAt: new Date(Date.now() + 60_000) },
      { mailboxId: googleId, messageId: "failed", version: taxonomyVersion, expiresAt: new Date(Date.now() + 60_000) },
    ]);
    expect((await app.request(path, { method: "DELETE" })).status).toBe(401);
    expect((await app.request(`/v1/mailboxes/${otherMailboxId}/categorization`, { method: "DELETE", headers: headers() })).status).toBe(404);
    const stopped = await app.request(path, { method: "DELETE", headers: headers() });
    expect(stopped.status).toBe(200);
    expect(await stopped.json()).toMatchObject({ enabled: false, completed: 1, pending: 0, failed: 0 });
    expect((await db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, googleId))).map((row) => row.messageId)).toEqual(["done"]);
    expect((await app.request(path, { method: "DELETE", headers: headers() })).status).toBe(200);
    await enqueue(googleId, [{ id: "ignored", sender: "S", subject: "S", preview: "P" }]);
    expect(await runCategorizationOnce("test")).toBeFalse();
    const restarted = await app.request(path, { method: "POST", headers: headers() });
    expect(restarted.status).toBe(202);
    expect(await restarted.json()).toMatchObject({ enabled: true, completed: 1, pending: 0, discovery: { discovered: 0, done: false } });
    await stopCategorization(googleId);
  } finally {
    await db.delete(user).where(eq(user.id, otherUserId));
    await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
  }
});

for (const outcome of ["success", "failure"] as const) {
  test(`stopping prevents an in-flight ${outcome} from changing a re-enabled queue`, async () => {
    const started = deferred<void>();
    const result = deferred<Category>();
    try {
      await beginCategorization(googleId);
      await enqueue(googleId, [{ id: "race", sender: "private", subject: "private", preview: "private" }]);
      const work = runCategorizationOnce("test", async () => {
        started.resolve();
        if (outcome === "failure") {
          await result.promise;
          throw new Error("model failed");
        }
        return result.promise;
      });
      await started.promise;
      expect((await app.request(`/v1/mailboxes/${googleId}/categorization`, { method: "DELETE", headers: headers() })).status).toBe(200);
      await beginCategorization(googleId);
      await enqueue(googleId, [{ id: "race", sender: "new", subject: "new", preview: "new" }]);
      result.resolve("primary");
      expect(await work).toBeTrue();
      const [row] = await db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, googleId));
      expect(row).toMatchObject({ messageId: "race", category: null, attempts: 0, lease: null });
      expect(await readPayload(row!.payloadId!)).toMatchObject({ sender: "new" });
    } finally {
      result.resolve("primary");
      await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
    }
  });
}

test("duplicate intake preserves summary expiry and missing payloads fail without a model call", async () => {
  try {
    await beginCategorization(googleId);
    const summary = { id: "ttl", sender: "S", subject: "S", preview: "P" };
    const fetchedAt = Date.now() - 60_000;
    await enqueue(googleId, [summary], undefined, fetchedAt);
    const jobs = () => db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, googleId));
    const [first] = await jobs();
    await enqueue(googleId, [{ ...summary, preview: "New" }]);
    expect(await jobs()).toMatchObject([{ payloadId: first!.payloadId, expiresAt: new Date(fetchedAt + 7_200_000) }]);
    expect(await readPayload(first!.payloadId!)).toMatchObject({ preview: "P" });
    await removePayloads([first!.payloadId]);
    let classified = false;
    expect(await runCategorizationOnce("test", async () => { classified = true; return "primary"; })).toBe(true);
    expect(classified).toBeFalse();
    expect(await jobs()).toMatchObject([{ payloadId: null, category: null }]);
  } finally {
    await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
  }
});

test("incoming classifications have priority with a slot for waiting backfill after ten", async () => {
  try {
    await beginCategorization(googleId);
    const summary = { sender: "S", subject: "S", preview: "P" };
    const payloadId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 60_000);
    await savePayload(payloadId, summary, expiresAt);
    await db.insert(categorizationItem).values({
      mailboxId: googleId, messageId: "backfill", version: 1, payloadId, expiresAt,
    });
    await enqueue(googleId, Array.from({ length: 11 }, (_, index) => ({ ...summary, id: `incoming-${index}` })));
    const priority = { incomingStreak: 0 };
    const run = () => runCategorizationOnce("test", async () => "primary", priority);
    for (let count = 0; count < 10; count++) expect(await run()).toBe(true);
    expect(priority.incomingStreak).toBe(10);
    expect((await categoryResults(googleId, ["backfill"])).size).toBe(0);
    expect(await run()).toBe(true);
    expect((await categoryResults(googleId, ["backfill"])).get("backfill")).toBe("primary");
  } finally {
    await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
  }
});

test("backfill resumes from its persisted cursor and stops at the end", async () => {
  try {
    const response = await app.request(`/v1/mailboxes/${googleId}/categorization`, { method: "POST", headers: headers() });
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ discovery: { discovered: 0, done: false } });
    const list: Parameters<typeof runBackfillOnce>[1] = async (_row, _token, _limit, cursor) => ({
      messages: [{
        id: cursor ? "page2" : "page1", sender: "S", subject: "S", preview: "P",
        receivedAt: "", unread: false, starred: false, hasAttachments: false, labelIds: [],
      }],
      nextCursor: cursor ? null : "next",
    });
    await runBackfillOnce(async () => "test", list);
    expect(await db.select().from(categorizationBackfill).where(eq(categorizationBackfill.mailboxId, googleId)))
      .toMatchObject([{ cursor: "next", discovered: 1, done: false }]);
    await runBackfillOnce(async () => "test", list);
    expect(await db.select().from(categorizationBackfill).where(eq(categorizationBackfill.mailboxId, googleId)))
      .toMatchObject([{ cursor: null, discovered: 2, done: true }]);
    expect(await db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, googleId)))
      .toMatchObject([{ messageId: "page1", incoming: false }, { messageId: "page2", incoming: false }]);
  } finally {
    await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
  }
});

for (const fails of [false, true]) {
  test(`a stopped backfill (${fails ? "provider failure" : "provider success"}) cannot write into a re-enabled queue`, async () => {
    const started = deferred<void>();
    const release = deferred<void>();
    try {
      await beginCategorization(googleId);
      const oldJob = runBackfillOnce(async () => "test-google-token", async (...args) => {
        started.resolve();
        await release.promise;
        if (fails) throw new Error("Provider unavailable");
        return (await import("../src/services/mail")).listMessages(...args);
      });
      await started.promise;
      await stopCategorization(googleId);
      await beginCategorization(googleId);
      release.resolve();
      await oldJob;
      expect(await db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, googleId))).toEqual([]);
      expect(await db.select().from(categorizationBackfill).where(eq(categorizationBackfill.mailboxId, googleId)))
        .toMatchObject([{ cursor: null, discovered: 0, done: false, error: null }]);
    } finally {
      release.resolve();
      await db.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, googleId));
    }
  });
}

test("authenticated image signing interoperates with the image proxy and fails closed", async () => {
  const env = {
    REMOTE_IMAGE_SECRET: "test-secret-with-more-than-32-characters",
    REMOTE_IMAGE_PROXY_ORIGIN: "https://proxy.example.test",
    REMOTE_IMAGE_CORS_ORIGINS: "http://localhost:1420",
  };
  const previous = Object.entries(env).map(([key, value]) => {
    const old = process.env[key];
    process.env[key] = value;
    return [key, old] as const;
  });
  const url = "https://images.example.test/logo.png?x=1#fragment";
  let imageResponse: (signal: AbortSignal) => Response = () => { throw new Error("Unexpected upstream request"); };
  const handleImage = createImageHandler(async (target, signal) => {
    expect(target.href).toBe("https://images.example.test/logo.png?x=1");
    return imageResponse(signal);
  }, 50);
  const sign = (urls: unknown[], authorized = true) => app.request("/v1/remote-images/sign", {
    method: "POST",
    headers: { ...(authorized ? headers() : {}), "content-type": "application/json" },
    body: JSON.stringify({ urls }),
  });
  try {
    expect((await sign([url], false)).status).toBe(401);
    expect((await sign([null])).status).toBe(400);
    const response = await sign([url, url, "https://sub.images.example.test/logo.png", "http://images.example.test/logo.png"]);
    expect(response.status).toBe(200);
    const { images } = await response.json() as { images: { url: string; proxyUrl: string }[] };
    expect(images.map((image) => image.url)).toEqual([url, "https://sub.images.example.test/logo.png"]);
    const signed = images[0]!.proxyUrl;
    const request = (target: string | URL = signed, origin = env.REMOTE_IMAGE_CORS_ORIGINS) =>
      new Request(target, { headers: { Origin: origin, Cookie: "private=value", Authorization: "Bearer private" } });
    expect((await handleImage(request(), { ...env, REMOTE_IMAGE_SECRET: undefined })).status).toBe(503);
    expect((await handleImage(request(signed, "null"), env)).status).toBe(403);
    const changed = new URL(signed);
    changed.searchParams.set("url", "https://images.example.test/other.png");
    expect((await handleImage(request(changed), env)).status).toBe(403);
    changed.searchParams.set("expires", "1000000000");
    expect((await handleImage(request(changed), env)).status).toBe(403);
    imageResponse = () => {
      return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), { headers: { "content-type": "image/png" } });
    };
    const raster = await handleImage(request(), env);
    expect(raster.status).toBe(200);
    expect(raster.headers.get("access-control-allow-origin")).toBe(env.REMOTE_IMAGE_CORS_ORIGINS);
    expect(raster.headers.get("cache-control")).toBe("no-store");
    imageResponse = () => new Response("<svg/>", { headers: { "content-type": "image/png" } });
    expect((await handleImage(request(), env)).status).toBe(502);
    imageResponse = () => new Response(new Uint8Array(5 * 1024 * 1024 + 1), { headers: { "content-type": "image/png" } });
    expect((await handleImage(request(), env)).status).toBe(502);
    imageResponse = () => Response.redirect("https://elsewhere.example.test/");
    expect((await handleImage(request(), env)).status).toBe(502);
    let aborted = false;
    imageResponse = (signal) => {
      signal.addEventListener("abort", () => { aborted = true; });
      return new Response(new ReadableStream<Uint8Array>(), { headers: { "content-type": "image/png" } });
    };
    expect((await handleImage(request(), env)).status).toBe(504);
    expect(aborted).toBeTrue();
    delete process.env.REMOTE_IMAGE_SECRET;
    expect((await sign([url])).status).toBe(503);
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}, 10_000);

describe("mailbox API", () => {
  test("requires authentication and validates account ownership", async () => {
    expect((await app.request("/v1/mailboxes")).status).toBe(401);
    expect((await app.request(`/v1/mailboxes/${crypto.randomUUID()}/messages`, { headers: headers() })).status).toBe(404);
  });
  test("lists safe provider-specific account details and protects ownership", async () => {
    const otherUserId = crypto.randomUUID();
    const otherMailboxId = crypto.randomUUID();
    await db.insert(user).values({ id: otherUserId, name: "Other", email: `${otherUserId}@example.test` });
    await db.insert(account).values({
      id: otherMailboxId, accountId: "private-provider-id", userId: otherUserId, providerId: "google",
      accessToken: "private-access-token", refreshToken: "private-refresh-token", idToken: "private-id-token",
      scope: "https://www.googleapis.com/auth/gmail.readonly",
    });
    try {
      expect((await app.request(`/v1/mailboxes/${googleId}`)).status).toBe(401);
      expect((await app.request(`/v1/mailboxes/${otherMailboxId}`, { headers: headers() })).status).toBe(404);
      const list = await app.request("/v1/mailboxes", { headers: headers() });
      expect(list.headers.get("cache-control")).toBe("no-store");
      const payload = await list.json() as { mailboxes: unknown[] };
      expect(payload.mailboxes).toHaveLength(2);
      expect(payload.mailboxes).toContainEqual({
        id: googleId, provider: "google", email: "gmail-owner@example.test",
        connected: true, status: "connected", canRead: true, canModify: false, canSend: false,
      });
      expect(payload.mailboxes).toContainEqual({
        id: microsoftId, provider: "microsoft", email: "graph-owner@example.test",
        connected: true, status: "connected", canRead: true, canModify: false, canSend: false,
      });
      const detail = await app.request(`/v1/mailboxes/${googleId}`, { headers: headers() });
      expect(detail.headers.get("cache-control")).toBe("no-store");
      expect(await detail.json()).toEqual({ mailbox: payload.mailboxes.find((box: any) => box.id === googleId) });
      const serialized = JSON.stringify(payload);
      for (const secret of ["test-google-token", "test-graph-token", "own-private-provider-id", "own-private-refresh-token", "own-private-id-token", "private-provider-id", "private-access-token", "private-refresh-token", "private-id-token"]) {
        expect(serialized).not.toContain(secret);
      }
    } finally {
      await db.delete(user).where(eq(user.id, otherUserId));
    }
  });
  test("profile failures and missing mail do not fail the account list", async () => {
    const previousFetch = globalThis.fetch;
    globalThis.fetch = (async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (url.pathname.endsWith("/profile")) return new Response(null, { status: 401 });
      if (url.pathname === "/v1.0/me") return Response.json({ mail: null, userPrincipalName: "not-a-mailbox@example.test" });
      return previousFetch(input, init);
    }) as typeof fetch;
    try {
      const response = await app.request("/v1/mailboxes", { headers: headers() });
      expect(response.status).toBe(200);
      const { mailboxes } = await response.json() as { mailboxes: { id: string; email: string | null; connected: boolean }[] };
      expect(mailboxes.find((box) => box.id === googleId)).toMatchObject({ email: null, connected: false, status: "needs_reconnect" });
      expect(mailboxes.find((box) => box.id === microsoftId)).toMatchObject({ email: null, connected: true });
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
  test("invalid provider addresses are not returned", async () => {
    const previousFetch = globalThis.fetch;
    globalThis.fetch = (async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (url.pathname.endsWith("/profile")) return Response.json({ emailAddress: "invalid\u0000@example.test" });
      return previousFetch(input, init);
    }) as typeof fetch;
    try {
      const response = await app.request(`/v1/mailboxes/${googleId}`, { headers: headers() });
      expect(await response.json()).toMatchObject({ mailbox: { email: null } });
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
  test("accounts without read scope return no address without contacting providers", async () => {
    const id = crypto.randomUUID();
    await db.insert(account).values({
      id, accountId: crypto.randomUUID(), userId, providerId: "google",
      accessToken: "secret", scope: "https://www.googleapis.com/auth/gmail.send",
    });
    const previousFetch = globalThis.fetch;
    globalThis.fetch = (() => { throw new Error("Unexpected provider call"); }) as typeof fetch;
    try {
      const response = await app.request(`/v1/mailboxes/${id}`, { headers: headers() });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ mailbox: {
        id, provider: "google", email: null, connected: false, status: "needs_reconnect",
        canRead: false, canModify: false, canSend: true,
      } });
    } finally {
      globalThis.fetch = previousFetch;
      await db.delete(account).where(eq(account.id, id));
    }
  });
  test("lists connected providers and reads Gmail metadata and body", async () => {
    const list = await app.request("/v1/mailboxes", { headers: headers() });
    const { mailboxes } = await list.json() as any;
    expect(mailboxes.filter((box: any) => box.connected)).toHaveLength(2);
    const inbox = await app.request(`/v1/mailboxes/${googleId}/messages`, { headers: headers() });
    const page = await inbox.json() as any;
    expect(page.messages[0]).toMatchObject({ id: "m1", sender: "LinkedIn", senderEmail: "messages-noreply@linkedin.com", to: ["You"], subject: "Test", unread: true, hasAttachments: true });
    expect(page.nextCursor).toBe("next");
    const detail = await app.request(`/v1/mailboxes/${googleId}/messages/m1`, { headers: headers() });
    expect((await detail.json() as any).message).toMatchObject({ senderEmail: "messages-noreply@linkedin.com", to: ["You"], body: "Message body" });
  });
  test("reads Graph inbox and body", async () => {
    const inbox = await app.request(`/v1/mailboxes/${microsoftId}/messages`, { headers: headers() });
    expect((await inbox.json() as any).messages[0]).toMatchObject({ id: "g1", senderEmail: "sender@example.com", to: ["Recipient"], unread: false, hasAttachments: true });
    const detail = await app.request(`/v1/mailboxes/${microsoftId}/messages/g1`, { headers: headers() });
    expect((await detail.json() as any).message).toMatchObject({ senderEmail: "sender@example.com", to: ["Recipient"], body: "Graph body" });
  });
  test("looks up Microsoft contact photos even when stored scopes are stale", async () => {
    const previousFetch = globalThis.fetch;
    const paths: string[] = [];
    globalThis.fetch = (async (input) => {
      const url = new URL(String(input));
      paths.push(url.pathname);
      if (url.pathname.endsWith("/messages/g1")) {
        return Response.json({ from: { emailAddress: { address: "person@example.com" } } });
      }
      if (url.pathname.endsWith("/me/contacts")) return Response.json({ value: [{ id: "contact-id" }] });
      if (url.pathname.endsWith("/contacts/contact-id/photo/$value")) {
        return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } });
      }
      throw new Error(`Unexpected Graph request: ${url.pathname}`);
    }) as typeof fetch;
    try {
      const response = await app.request(`/v1/mailboxes/${microsoftId}/messages/g1/sender-photo`, { headers: headers() });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ photo: "data:image/jpeg;base64,AQID" });
      expect(paths).toContain("/v1.0/me/contacts");
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
  test("read-only grants cannot modify or send mail", async () => {
    const options = { headers: { ...headers(), "content-type": "application/json" } };
    const modify = await app.request(`/v1/mailboxes/${googleId}/messages/m1`, {
      ...options, method: "PATCH", body: JSON.stringify({ action: "archive" }),
    });
    expect(modify.status).toBe(403);
    const send = await app.request(`/v1/mailboxes/${microsoftId}/messages/send`, {
      ...options, method: "POST", body: JSON.stringify({ to: ["test@example.test"], subject: "Test", body: "" }),
    });
    expect(send.status).toBe(403);
    const exposedToken = await app.request("/api/auth/get-access-token", {
      ...options, method: "POST", body: JSON.stringify({ accountId: googleId }),
    });
    expect(exposedToken.status).toBe(404);
  });

  test("rejects invalid limits and batches", async () => {
    expect((await app.request(`/v1/mailboxes/${googleId}/messages?limit=1000`, { headers: headers() })).status).toBe(400);
    expect((await app.request(`/v1/mailboxes/${googleId}/messages/batch-get`, { method: "POST", headers: { ...headers(), "content-type": "application/json" }, body: JSON.stringify({ ids: [] }) })).status).toBe(400);
  });

  test("matches any native label across sparse provider pages without dropping the cursor", async () => {
    const path = `/v1/mailboxes/${microsoftId}/messages?folder=inbox&limit=1&label=Projects&label=Billing`;
    async function loadPage(cursor?: string) {
      const response = await app.request(cursor ? `${path}&cursor=${encodeURIComponent(cursor)}` : path, { headers: headers() });
      expect(response.status).toBe(200);
      return await response.json() as { messages: { id: string }[]; nextCursor: string | null };
    }

    const first = await loadPage();
    expect(first.messages).toEqual([]);
    expect(first.nextCursor).toBeString();
    const second = await loadPage(first.nextCursor!);
    expect(second.messages.map(({ id }) => id)).toEqual(["g-filter-3"]);
    expect(second.nextCursor).toBeString();
    const third = await loadPage(second.nextCursor!);
    expect(third.messages.map(({ id }) => id)).toEqual(["g-filter-4"]);
    expect(third.nextCursor).toBeNull();

    const gmail = await app.request(`/v1/mailboxes/${googleId}/messages?folder=all&label=Label_1`, { headers: headers() });
    expect(gmail.status).toBe(200);
    expect(await gmail.json()).toMatchObject({ messages: [{ id: "all1" }] });
    expect((await app.request(`${path}&label=%0A`, { headers: headers() })).status).toBe(400);
  });

  test("lists messages from non-inbox folders", async () => {
    expect((await app.request(`/v1/mailboxes/${googleId}/messages?folder=nope`, { headers: headers() })).status).toBe(400);
    const gmailSent = await app.request(`/v1/mailboxes/${googleId}/messages?folder=sent`, { headers: headers() });
    expect(gmailSent.status).toBe(200);
    expect((await gmailSent.json() as any).messages[0]).toMatchObject({ id: "s1", subject: "Sent test" });
    const gmailArchive = await app.request(`/v1/mailboxes/${googleId}/messages?folder=archive`, { headers: headers() });
    expect(gmailArchive.status).toBe(200);
    expect((await gmailArchive.json() as any).messages[0].id).toBe("a1");
    const graphSent = await app.request(`/v1/mailboxes/${microsoftId}/messages?folder=sent`, { headers: headers() });
    expect(graphSent.status).toBe(200);
    expect((await graphSent.json() as any).messages[0].id).toBe("g-sent");
    const graphArchive = await app.request(`/v1/mailboxes/${microsoftId}/messages?folder=archive`, { headers: headers() });
    expect(graphArchive.status).toBe(200);
    expect((await graphArchive.json() as any).messages[0].id).toBe("g-archive");
    const gmailAll = await app.request(`/v1/mailboxes/${googleId}/messages?folder=all`, { headers: headers() });
    expect(gmailAll.status).toBe(200);
    expect((await gmailAll.json() as any).messages[0].id).toBe("all1");
    const graphAll = await app.request(`/v1/mailboxes/${microsoftId}/messages?folder=all`, { headers: headers() });
    expect(graphAll.status).toBe(200);
    expect((await graphAll.json() as any).messages[0].id).toBe("g-all");
    const gmailStarred = await app.request(`/v1/mailboxes/${googleId}/messages?folder=starred`, { headers: headers() });
    expect(gmailStarred.status).toBe(200);
    expect((await gmailStarred.json() as any).messages[0].id).toBe("star1");
    const graphStarred = await app.request(`/v1/mailboxes/${microsoftId}/messages?folder=starred`, { headers: headers() });
    expect(graphStarred.status).toBe(200);
    expect((await graphStarred.json() as any).messages[0].id).toBe("g-starred");
  });

  test("lists labels and rejects unsupported message actions", async () => {
    const gmailLabels = await app.request(`/v1/mailboxes/${googleId}/labels`, { headers: headers() });
    expect(gmailLabels.status).toBe(200);
    expect((await gmailLabels.json() as any).labels).toEqual([{ id: "Label_1", name: "Projects" }]);
    const graphLabels = await app.request(`/v1/mailboxes/${microsoftId}/labels`, { headers: headers() });
    expect(graphLabels.status).toBe(200);
    expect((await graphLabels.json() as any).labels).toEqual([{ id: "Projects", name: "Projects" }]);
    const bad = await app.request(`/v1/mailboxes/${googleId}/messages/m1`, {
      method: "PATCH",
      headers: { ...headers(), "content-type": "application/json" },
      body: JSON.stringify({ action: "explode" }),
    });
    expect(bad.status).toBe(400);
  });
});
