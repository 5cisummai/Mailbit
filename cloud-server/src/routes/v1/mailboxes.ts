import { createRule, disableRule, listRuleRuns, listRules } from "../../services/rule-jobs";
import { ruleConfig } from "../../services/rule-runner";
import { incomingSyncEnabled } from "../../services/categorization-sync";
import { enqueueMailEmbeddings, semanticMailMatches } from "../../services/semantic-mail";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { and, eq } from "drizzle-orm";
import { account } from "../../db/auth-schema";
import { categorizationItem, categorizationMailbox, mailEmbeddingJob, mailRule } from "../../db/app-schema";
import { db } from "../../db/client";
import { accountReference, diagnostic, diagnosticError, errorKind } from "../../lib/diagnostics";
import { MailError, validId, ownedMailbox, isConnectedMailbox, hasCapability, providerToken, inboxActivity, listAttachments, downloadAttachment, loadMessage, loadConversation, listMessages, searchMessages, listLabeledMessages, listLabels, mutateMessage, createDraft, parseDraftContent, sendMessage, loadDraft, saveDraft, deleteDraft, parseMailFolder, type Mailbox, type MessageAction, type OutgoingFile } from "../../services/mail";
import { mailboxDetails } from "../../services/mailbox-details";
import { removePayloads } from "../../services/categorization-payloads";
import { asMailbox } from "../../services/mailbox-oauth";
import { googleSenderPhoto, microsoftSenderPhoto } from "../../services/sender-photo";
import { applyTaxonomy, beginCategorization, categorizationApplySnapshot, categorizationStatus, categorySnapshot, categoryViews, deleteCategoryView, enqueue, setManualCategory, stopCategorization } from "../../services/categorization-jobs";
import { proposeCategories, titleCaseCategory, validCategories, validPrompt, validViewName, type Summary } from "../../services/categorization";
import { sessionMiddleware } from "../../middleware/session";
import { BillingError } from "../../services/billing";
import type { AppEnv } from "../../types/context";

const mailboxes = new Hono<AppEnv>();
mailboxes.use("*", sessionMiddleware, async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (!c.get("session")) return c.json({ message: "Unauthorized." }, 401);
  await next();
});
mailboxes.onError((error, c) => {
  if (error instanceof BillingError) return c.json({ message: error.message, resetsAt: error.resetsAt }, error.status);
  if (error instanceof MailError) return c.json({ message: error.message }, error.status as 400 | 401 | 403 | 404 | 410 | 429 | 502);
  console.error("Mailbox request failed", error.name);
  return c.json({ message: "Could not reach the mail provider." }, 502);
});
mailboxes.get("/", async (c) => {
  const rows = await db.select().from(account).where(eq(account.userId, c.get("session")!.user.id));
  const supported = rows.map(asMailbox).filter(isConnectedMailbox);
  return c.json({ mailboxes: await Promise.all(supported.map((row) => mailboxDetails(row, c.req.raw.headers))) });
});
mailboxes.get("/inbox-activity", async (c) => {
  const since = Number(c.req.query("since"));
  if (!Number.isSafeInteger(since) || since <= 0 || since > 8_640_000_000_000_000) {
    throw new MailError(400, "Invalid inbox activity start time.");
  }
  const rows = await db.select().from(account).where(eq(account.userId, c.get("session")!.user.id));
  const readable = rows.map(asMailbox).filter((row): row is Mailbox => !!row && hasCapability(row, "read"));
  const mailboxes = await Promise.all(readable.map(async (row) => {
    try {
      const token = await providerToken(row, c.req.raw.headers);
      return { id: row.id, activity: await inboxActivity(row, token, since) };
    } catch {
      return { id: row.id, activity: null };
    }
  }));
  return c.json({ mailboxes });
});
mailboxes.get("/compose-capabilities", (c) => c.json({ richText: true, ccBcc: true }));
mailboxes.get("/:mailboxId", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  return c.json({ mailbox: await mailboxDetails(row, c.req.raw.headers) });
});
mailboxes.delete("/:mailboxId", async (c) => {
  const id = c.req.param("mailboxId");
  const owner = and(eq(account.id, id), eq(account.userId, c.get("session")!.user.id));
  const payloads = await db.transaction(async (tx) => {
    const [accountRow] = await tx.select().from(account).where(owner).for("update");
    const mailbox = asMailbox(accountRow);
    if (!isConnectedMailbox(mailbox)) throw new MailError(404, "Mailbox not found.");

    const queued = await tx.select({ id: categorizationItem.payloadId }).from(categorizationItem)
      .where(eq(categorizationItem.mailboxId, id));
    if (mailbox.separateGrant) {
      await tx.delete(account).where(owner);
    } else {
      // Legacy mail grants share the OAuth identity Mailbit uses for sign-in.
      await tx.update(account).set({
        mailboxEmail: null, scope: null, accessToken: null, refreshToken: null,
        accessTokenExpiresAt: null, refreshTokenExpiresAt: null,
      }).where(owner);
      await tx.delete(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, id));
      await tx.delete(mailEmbeddingJob).where(eq(mailEmbeddingJob.mailboxId, id));
      await tx.delete(mailRule).where(eq(mailRule.mailboxId, id));
    }
    return queued;
  });
  await removePayloads(payloads.map(({ id }) => id));
  return c.json({ removed: true });
});
mailboxes.get("/:mailboxId/rules", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  return c.json(await listRules(row.id));
});
mailboxes.post("/:mailboxId/rules", bodyLimit({ maxSize: 8192 }), async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  if (!incomingSyncEnabled() || !hasCapability(row, "read")) {
    throw new MailError(403, "Enable incoming mail sync and grant mailbox access before adding rules.");
  }
  const config = ruleConfig.safeParse(await c.req.json().catch(() => null));
  if (!config.success) return c.json({ message: "Invalid rule configuration." }, 400);
  if (config.data.actions.some(({ kind }) => kind !== "email.categorize") && !hasCapability(row, "modify")) {
    throw new MailError(403, "Reconnect this account to grant mailbox modification access.");
  }
  return c.json(await createRule(row.id, config.data), 201);
});
mailboxes.get("/:mailboxId/rules/:ruleId/runs", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  return c.json(await listRuleRuns(row.id, c.req.param("ruleId")));
});
mailboxes.delete("/:mailboxId/rules/:ruleId", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  await disableRule(row.id, c.req.param("ruleId"));
  return c.body(null, 204);
});
mailboxes.get("/:mailboxId/categorization", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  return c.json(await categorizationStatus(row.id));
});
const categorizationBodyLimit = bodyLimit({
  maxSize: 16_384, onError: (c) => c.json({ message: "Payload too large." }, 413),
});

mailboxes.get("/:mailboxId/categorization/views", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  return c.json({ views: await categoryViews(row.id) });
});

function parseCategoryView(value?: string) {
  if (value === undefined) return undefined;
  const version = Number(value);
  if (!Number.isInteger(version) || version < 1 || version > 2147483647) {
    throw new MailError(400, "Invalid category view.");
  }
  return version;
}

mailboxes.delete("/:mailboxId/categorization/views/:version", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const version = parseCategoryView(c.req.param("version"))!;
  if (version === 1) throw new MailError(400, "The Default view cannot be deleted.");
  if (!(await deleteCategoryView(row.id, version))) throw new MailError(404, "View not found.");
  return c.body(null, 204);
});

async function recentInbox(row: Mailbox, headers: Headers, limit: number) {
  const token = await providerToken(row, headers);
  const summaries: Summary[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < Math.ceil(limit / 50); page++) {
    const result = await listMessages(row, token, Math.min(50, limit - summaries.length), cursor);
    summaries.push(...result.messages);
    if (!result.nextCursor || result.nextCursor === cursor || summaries.length >= limit) break;
    cursor = result.nextCursor;
  }
  return summaries.slice(0, limit);
}

mailboxes.post("/:mailboxId/categorization/propose", categorizationBodyLimit, async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  if (c.req.header("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    return c.json({ message: "Expected application/json." }, 415);
  }
  const body: unknown = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).join(",") !== "prompt" || !validPrompt((body as { prompt?: unknown }).prompt)) {
    throw new MailError(400, "Provide a valid prompt.");
  }
  const summaries = await recentInbox(row, c.req.raw.headers, 30);
  try {
    return c.json(await proposeCategories((body as { prompt: string }).prompt, summaries, row.userId));
  } catch (error) {
    if (error instanceof BillingError) throw error;
    return c.json({ message: "Could not generate a private category proposal." }, 502);
  }
});

mailboxes.post("/:mailboxId/categorization/apply", categorizationBodyLimit, async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  if (c.req.header("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    return c.json({ message: "Expected application/json." }, 415);
  }
  const body: unknown = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      !["categories,prompt,version", "categories,name,prompt,version"].includes(Object.keys(body).sort().join(","))) {
    throw new MailError(400, "Provide a prompt, categories, and version.");
  }
  const input = body as { prompt: unknown; categories: unknown; version: unknown; name?: unknown };
  if (!validPrompt(input.prompt) || !validCategories(input.categories) || (input.name !== undefined && !validViewName(input.name)) ||
      typeof input.version !== "number" || !Number.isInteger(input.version) || input.version < 1 || input.version >= 2147483647) {
    throw new MailError(400, "Provide a valid prompt, categories, and version.");
  }
  const snapshot = await categorizationApplySnapshot(row.id);
  if (snapshot.version !== input.version) {
    return c.json({ message: "Taxonomy version conflict." }, 409);
  }
  if (!(await applyTaxonomy(row.id, input.prompt, input.categories, input.version, snapshot.revision, input.name && titleCaseCategory(input.name)))) {
    return c.json({ message: "Categorization state changed." }, 409);
  }
  return c.json(await categorizationStatus(row.id));
});
mailboxes.post("/:mailboxId/categorization", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  await beginCategorization(row.id);
  return c.json(await categorizationStatus(row.id), 202);
});
mailboxes.delete("/:mailboxId/categorization", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  await stopCategorization(row.id);
  return c.json(await categorizationStatus(row.id));
});
mailboxes.delete("/:mailboxId/categorization/results", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  await stopCategorization(row.id, { clearResults: true });
  return c.json(await categorizationStatus(row.id));
});
mailboxes.get("/:mailboxId/messages", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const token = await providerToken(row, c.req.raw.headers);
  const requested = Number(c.req.query("limit") ?? 30);
  if (!Number.isInteger(requested) || requested < 1 || requested > 50) throw new MailError(400, "Limit must be between 1 and 50.");
  const cursor = c.req.query("cursor");
  if (cursor && (cursor.length > 4096 || /[\x00-\x1f]/.test(cursor))) throw new MailError(400, "Invalid cursor.");
  const folder = parseMailFolder(c.req.query("folder"));
  const category = c.req.query("category");
  if (category !== undefined && !["primary", "updates", "promotions", "newsletters"].includes(category)) {
    throw new MailError(400, "Invalid Mailbit label.");
  }
  const view = category ? 1 : parseCategoryView(c.req.query("view"));
  const fetchedAt = Date.now();
  const page = await listLabeledMessages(row, token, requested, cursor, folder, c.req.queries("label") ?? []);
  if (folder === "inbox") void enqueueMailEmbeddings(row.id, page.messages, false);
  const context = { provider: row.providerId, account: accountReference(row.id), folder, view: view ?? null, messageCount: page.messages.length };
  const [snapshot] = await Promise.all([
    categorySnapshot(row.id, page.messages.map((message: Summary) => message.id), view).catch((error: unknown) => {
      diagnostic("categorization.inbox_snapshot_failed", { ...context, ...diagnosticError(error) });
      return null;
    }),
    folder === "inbox" && process.env.CATEGORIZATION_INBOX_FALLBACK !== "false"
      ? enqueue(row.id, page.messages, undefined, fetchedAt).catch((error: unknown) => {
          diagnostic("categorization.inbox_enqueue_failed", { ...context, ...diagnosticError(error) });
        })
      : Promise.resolve(),
  ]);
  if (!snapshot && category) throw new MailError(503, "Could not load this Mailbit label. Try again.");
  const messages = page.messages.flatMap((message: Summary) => {
    const assigned = snapshot?.results.get(message.id);
    if (category && assigned !== category) return [];
    return [assigned ? { ...message, category: assigned } : message];
  });
  return c.json({ ...page, taxonomy: snapshot?.taxonomy ?? null, messages });
});
mailboxes.get("/:mailboxId/messages/:messageId/conversation", async (c) => {
  const id = c.req.param("messageId");
  if (!validId(id)) throw new MailError(400, "Invalid message ID.");
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const token = await providerToken(row, c.req.raw.headers);
  const messages = await loadConversation(row, token, id);
  return c.json({ messages: messages.map(({ id, sender, subject, preview, receivedAt }) => ({
    id, sender, subject, preview, receivedAt,
  })) });
});
mailboxes.get("/:mailboxId/messages/search", async (c) => {
  const query = c.req.query("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 250 || /[\x00-\x1f\x7f]/.test(query)) {
    throw new MailError(400, "Search terms must contain between 2 and 250 characters.");
  }
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const token = await providerToken(row, c.req.raw.headers);
  const mode = c.req.query("mode") ?? "keyword";
  if (mode === "keyword") return c.json({ messages: await searchMessages(row, token, query) });
  if (mode !== "semantic") throw new MailError(400, "Unknown search mode.");
  const ids = await semanticMailMatches(row, query);
  // Re-read semantic results so deleted or inaccessible mail never appears.
  const matches = await Promise.all(ids.map(async (id) => {
    try {
      return await loadMessage(row, token, id);
    } catch (error) {
      if (error instanceof MailError && (error.status === 404 || error.status === 410)) return;
      throw error;
    }
  }));
  return c.json({ messages: matches.filter(Boolean) });
});

mailboxes.get("/:mailboxId/messages/:messageId", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const token = await providerToken(row, c.req.raw.headers);
  const message = await loadMessage(row, token, c.req.param("messageId"), true);
  const view = parseCategoryView(c.req.query("view"));
  try {
    const snapshot = await categorySnapshot(row.id, [message.id], view);
    const category = snapshot.results.get(message.id);
    return c.json({ taxonomy: snapshot.taxonomy, message: category ? { ...message, category } : message });
  } catch {
    console.error("Could not load message category");
    return c.json({ message, taxonomy: null });
  }
});
mailboxes.put("/:mailboxId/messages/:messageId/category", bodyLimit({
  maxSize: 4096, onError: (c) => c.json({ message: "Payload too large." }, 413),
}), async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const id = c.req.param("messageId");
  if (!validId(id)) throw new MailError(400, "Invalid message ID.");
  if (c.req.header("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    return c.json({ message: "Expected application/json." }, 415);
  }
  const body: unknown = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).sort().join(",") !== "category,version" ||
      typeof (body as { category?: unknown }).category !== "string" ||
      typeof (body as { version?: unknown }).version !== "number" ||
      !Number.isInteger((body as { version: number }).version) ||
      (body as { version: number }).version < 1 || (body as { version: number }).version > 2147483647) {
    throw new MailError(400, "Provide a category and taxonomy version.");
  }
  const { category, version } = body as { category: string; version: number };
  const result = await setManualCategory(row.id, id, category, version);
  if (result === "conflict") return c.json({ message: "Taxonomy version conflict." }, 409);
  if (result === "invalid") throw new MailError(400, "Provide a supported category.");
  return c.json({ category, version });
});
mailboxes.get("/:mailboxId/messages/:messageId/sender-photo", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const id = c.req.param("messageId");
  if (!validId(id)) throw new MailError(400, "Invalid message ID.");
  if (row.providerId !== "microsoft" && row.providerId !== "google") return c.json({ photo: null });
  const token = await providerToken(row, c.req.raw.headers);
  if (row.providerId === "google") {
    // Stored account.scope can lag the live token; always attempt and soft-fail.
    return c.json({ photo: await googleSenderPhoto(token, id, true) });
  }
  return c.json({ photo: await microsoftSenderPhoto(token, id) });
});
mailboxes.post("/:mailboxId/messages/batch-get", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const body = await c.req.json().catch(() => null);
  if (!Array.isArray(body?.ids) || body.ids.length < 1 || body.ids.length > 20 || body.ids.some((id: unknown) => typeof id !== "string" || !validId(id))) throw new MailError(400, "Provide between 1 and 20 message IDs.");
  if (c.req.query("fields") === "category") {
    const snapshot = await categorySnapshot(row.id, body.ids, parseCategoryView(c.req.query("view")));
    return c.json({
      taxonomy: snapshot.taxonomy,
      results: body.ids.map((id: string) => ({ id, message: { id, category: snapshot.results.get(id) } })),
    });
  }
  const token = await providerToken(row, c.req.raw.headers);
  const results = await Promise.all(body.ids.map(async (id: string) => { try { return { id, message: await loadMessage(row, token, id, true) }; } catch { return { id, error: "Could not load message." }; } }));
  try {
    const snapshot = await categorySnapshot(row.id, body.ids, parseCategoryView(c.req.query("view")));
    return c.json({ taxonomy: snapshot.taxonomy, results: results.map((result) => {
      const category = snapshot.results.get(result.id);
      return result.message && category ? { ...result, message: { ...result.message, category } } : result;
    }) });
  } catch {
    console.error("Could not load message categories");
  }
  return c.json({ results, taxonomy: null });
});
mailboxes.get("/:mailboxId/labels", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const token = await providerToken(row, c.req.raw.headers);
  return c.json({ labels: await listLabels(row, token) });
});
mailboxes.patch("/:mailboxId/messages/:messageId", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const id = c.req.param("messageId");
  const body = await c.req.json().catch(() => ({})) ?? {};
  const action = body.action as MessageAction | undefined;
  const supported: MessageAction[] = ["read", "unread", "archive", "trash", "star", "unstar", "snooze", "add-label", "remove-label"];
  if (!validId(id) || !action || !supported.includes(action)) {
    throw new MailError(400, "Provide a message ID and a supported action.");
  }
  const context = { provider: row.providerId, account: accountReference(row.id), action };
  diagnostic("mailbox.action_started", context);
  try {
    await mutateMessage(row, c.req.raw.headers, id, action, { until: body.until, labelId: body.labelId });
  } catch (error) {
    diagnostic("mailbox.action_failed", {
      ...context,
      status: error instanceof MailError ? error.status : null,
      reason: error instanceof MailError ? "mail_error" : errorKind(error),
    });
    throw error;
  }
  diagnostic("mailbox.action_completed", context);
  return c.body(null, 204);
});

mailboxes.get("/:mailboxId/messages/:messageId/attachments", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const token = await providerToken(row, c.req.raw.headers, "read");
  return c.json({ attachments: await listAttachments(row, token, c.req.param("messageId")) });
});

mailboxes.get("/:mailboxId/messages/:messageId/attachments/:attachmentId", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const token = await providerToken(row, c.req.raw.headers, "read");
  const file = await downloadAttachment(row, token, c.req.param("messageId"), c.req.param("attachmentId"));
  return new Response(file.body, { headers: {
    "Cache-Control": "no-store",
    "Content-Type": "application/octet-stream",
    "Content-Disposition": "attachment",
    "X-Content-Type-Options": "nosniff",
  } });
});

const maxAttachmentBytes = 20 * 1024 * 1024;
const draftLimit = bodyLimit({
  maxSize: maxAttachmentBytes + 650_000,
  onError: (c) => c.json({ message: "Message with attachments is too large." }, 413),
});

async function readDraftContent(request: Request, allowEmpty = false) {
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("multipart/form-data")) {
    return parseDraftContent(await request.json().catch(() => null), allowEmpty);
  }
  const form = await request.formData().catch(() => null);
  let content: unknown;
  try { content = JSON.parse(String(form?.get("message"))); } catch {
    throw new MailError(400, "Invalid message content.");
  }
  const fields = parseDraftContent(content, allowEmpty);
  const entries = form?.getAll("file") ?? [];
  const files: OutgoingFile[] = [];
  let size = 0;
  if (entries.length > 50) throw new MailError(400, "A message can contain up to 50 attachments.");
  for (const file of entries) {
    if (!(file instanceof File) || !file.name || file.name.length > 255 ||
      /[\x00-\x1f\x7f/\\]/.test(file.name)) throw new MailError(400, "Invalid attachment filename.");
    size += file.size;
    if (size > maxAttachmentBytes) throw new MailError(413, "Attachments can total up to 20 MiB.");
    files.push({ name: file.name, bytes: Buffer.from(await file.arrayBuffer()) });
  }
  const retained = form?.getAll("retain") ?? [];
  if (retained.length > 50 || !retained.every((id) => typeof id === "string" && validId(id))) {
    throw new MailError(400, "Invalid retained attachments.");
  }
  return { ...fields, files, retained: retained as string[] };
}

mailboxes.post("/:mailboxId/messages/send", draftLimit, async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const content = await readDraftContent(c.req.raw);
  const token = await providerToken(row, c.req.raw.headers, "send");
  const modifyToken = row.providerId === "microsoft" && "files" in content &&
    (content.files ?? []).reduce((total, file) => total + file.bytes.length, 0) > 2 * 1024 * 1024 &&
    hasCapability(row, "modify") ? await providerToken(row, c.req.raw.headers, "modify") : undefined;
  await sendMessage(row, token, content, modifyToken);
  return c.body(null, 202);
});

mailboxes.get("/:mailboxId/drafts/:id", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const draft = await loadDraft(row, await providerToken(row, c.req.raw.headers), c.req.param("id"));
  const supportsRichText = c.req.query("richText") === "true";
  const supportsCcBcc = c.req.query("ccBcc") === "true";
  return c.json({
    ...draft,
    html: supportsRichText ? draft.html : undefined,
    cc: supportsCcBcc ? draft.cc : undefined,
    bcc: supportsCcBcc ? draft.bcc : undefined,
    editable: draft.editable && (supportsRichText || !draft.html) && (supportsCcBcc || (!draft.cc && !draft.bcc)),
  });
});
mailboxes.post("/:mailboxId/drafts", draftLimit, async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const content = await readDraftContent(c.req.raw, true);
  const saved = await createDraft(row, c.req.raw.headers, content);
  return c.json(saved, 201);
});
mailboxes.put("/:mailboxId/drafts/:id", draftLimit, async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const content = await readDraftContent(c.req.raw, true);
  return c.json(await saveDraft(row, await providerToken(row, c.req.raw.headers, "modify"), content, c.req.param("id")));
});
mailboxes.post("/:mailboxId/drafts/:id/send", draftLimit, async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  const content = await readDraftContent(c.req.raw);
  const token = await providerToken(row, c.req.raw.headers, "modify");
  const sendToken = await providerToken(row, c.req.raw.headers, "send");
  await saveDraft(row, token, content, c.req.param("id"), sendToken);
  return c.body(null, 202);
});
mailboxes.delete("/:mailboxId/drafts/:id", async (c) => {
  const row = await ownedMailbox(c.get("session")!.user.id, c.req.param("mailboxId"));
  await deleteDraft(row, await providerToken(row, c.req.raw.headers, "modify"), c.req.param("id"));
  return c.body(null, 204);
});

export default mailboxes;
