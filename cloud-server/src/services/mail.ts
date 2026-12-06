import { convert } from "html-to-text";
import { sanitizeComposeHtml } from "./compose-html";
import { and, eq } from "drizzle-orm";
import { account } from "../db/auth-schema";
import { db } from "../db/client";
import { auth } from "../lib/auth";
import { accountReference, diagnostic, errorKind, scopeSummary } from "../lib/diagnostics";
import { gmailHasAttachments } from "./mail-attachments";
import { parseMailboxAddress, parseMailboxAddressList } from "./mail-address";
import { asMailbox, MailboxReconnectError, separateMailboxToken, type Mailbox } from "./mailbox-oauth";

export type { Mailbox, Provider } from "./mailbox-oauth";
export type MailFolder = "inbox" | "sent" | "drafts" | "spam" | "trash" | "archive" | "all" | "starred";
type Message = {
  id: string;
  conversationId?: string;
  internetMessageId?: string;
  sender: string;
  senderEmail?: string;
  to?: string[];
  subject: string;
  preview: string;
  receivedAt: string;
  unread: boolean;
  starred: boolean;
  hasAttachments: boolean;
  labelIds: string[];
  body?: string;
  html?: string;
};
export type MailLabel = { id: string; name: string };
type GmailFolderQuery = { labelIds: string } | { q: string } | { all: true };
type MicrosoftFolderQuery = { folder: string } | { filter: string } | { all: true };

const googleFolders = {
  inbox: { labelIds: "INBOX" },
  sent: { labelIds: "SENT" },
  drafts: { labelIds: "DRAFT" },
  spam: { labelIds: "SPAM" },
  trash: { labelIds: "TRASH" },
  archive: { q: "in:archive" },
  all: { all: true },
  starred: { labelIds: "STARRED" },
} as const satisfies Record<MailFolder, GmailFolderQuery>;

const microsoftFolders = {
  inbox: { folder: "inbox" },
  sent: { folder: "sentitems" },
  drafts: { folder: "drafts" },
  spam: { folder: "junkemail" },
  trash: { folder: "deleteditems" },
  archive: { folder: "archive" },
  all: { all: true },
  starred: { filter: "flag/flagStatus eq 'flagged'" },
} as const satisfies Record<MailFolder, MicrosoftFolderQuery>;

export function parseMailFolder(value: string | undefined): MailFolder {
  switch (value) {
    case undefined:
    case "":
    case "inbox":
      return "inbox";
    case "sent":
    case "drafts":
    case "spam":
    case "trash":
    case "archive":
    case "all":
    case "starred":
      return value;
    default:
      throw new MailError(400, "Unsupported folder.");
  }
}

export class MailError extends Error { constructor(public status: number, message: string, public retryAfterMs?: number) { super(message); } }
export function validId(id: string) { return id.length > 0 && id.length <= 512 && id !== "." && id !== ".." && !/[\x00-\x1f]/.test(id); }
export function hasReadAccess(row: Mailbox) {
  const scopes = (row.scope ?? "").split(/[ ,]+/).map((scope) => scope.toLowerCase());
  return row.providerId === "google"
    ? scopes.some((scope) => ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.modify", "https://mail.google.com/"].includes(scope))
    : scopes.some((scope) => ["mail.read", "mail.readwrite", "https://graph.microsoft.com/mail.read", "https://graph.microsoft.com/mail.readwrite"].includes(scope));
}
export type Capability = "read" | "modify" | "send";

export function hasCapability(row: Mailbox, capability: Capability) {
  if (capability === "read") return hasReadAccess(row);
  const scopes = (row.scope ?? "").toLowerCase().split(/[ ,]+/);
  if (row.providerId === "google") {
    if (scopes.includes("https://mail.google.com/")) return true;
    if (capability === "modify") return scopes.includes("https://www.googleapis.com/auth/gmail.modify");
    return scopes.includes("https://www.googleapis.com/auth/gmail.send");
  }
  const required = capability === "modify" ? "mail.readwrite" : "mail.send";
  return scopes.includes(required) || scopes.includes("https://graph.microsoft.com/" + required);
}

export function isConnectedMailbox(row: Mailbox | null): row is Mailbox {
  return !!row && (row.separateGrant || !!row.mailboxEmail || hasCapability(row, "read") ||
    hasCapability(row, "modify") || hasCapability(row, "send"));
}

export async function ownedMailbox(userId: string, id: string): Promise<Mailbox> {
  const [row] = await db.select().from(account).where(and(eq(account.id, id), eq(account.userId, userId)));
  const mailbox = asMailbox(row);
  if (!isConnectedMailbox(mailbox)) throw new MailError(404, "Mailbox not found.");
  return mailbox;
}
export async function providerToken(row: Mailbox, headers: Headers, capability: Capability = "read") {
  if (!hasCapability(row, capability)) {
    diagnostic("mailbox.permission_denied", {
      provider: row.providerId,
      account: accountReference(row.id),
      capability,
      ...scopeSummary(row.scope),
      source: "stored_scopes",
    });
    throw new MailError(403, "Reconnect this account to grant mailbox access.");
  }
  if (row.separateGrant) return connectedMailboxToken(row);
  try {
    const result = await auth.api.getAccessToken({ body: { accountId: row.id }, headers });
    if (!result.accessToken) throw new Error();
    if (capability !== "read") {
      diagnostic("mailbox.token_available", {
        provider: row.providerId,
        account: accountReference(row.id),
        capability,
        ...scopeSummary(row.scope),
        scopeSource: "stored_scopes",
      });
    }
    return result.accessToken;
  } catch (error) {
    diagnostic("mailbox.token_failed", {
      provider: row.providerId,
      account: accountReference(row.id),
      capability,
      reason: errorKind(error),
    });
    throw new MailError(401, "Mailbox authorization expired. Sign in again to reconnect.");
  }
}
export async function offlineProviderToken(row: Mailbox, capability: Capability = "read") {
  if (!hasCapability(row, capability)) {
    if (capability === "read") throw new MailError(401, "Reconnect this mailbox to enable background categorization.");
    throw new MailError(403, "Reconnect this account to grant mailbox access.");
  }
  if (row.separateGrant) return connectedMailboxToken(row);
  if (!row.refreshToken ||
    (row.refreshTokenExpiresAt && row.refreshTokenExpiresAt <= new Date())) {
    throw new MailError(401, "Reconnect this mailbox to enable background categorization.");
  }
  try {
    const token = await auth.api.getAccessToken({ body: { userId: row.userId, accountId: row.id } });
    if (token.accessToken) return token.accessToken;
  } catch {
    // Better Auth resolves and refreshes this specific stored OAuth account.
  }
  throw new MailError(401, "Reconnect this mailbox to resume background categorization.");
}

async function connectedMailboxToken(row: Mailbox) {
  try {
    return await separateMailboxToken(row);
  } catch (error) {
    if (error instanceof MailboxReconnectError) throw new MailError(401, "Reconnect this mailbox to resume access.");
    throw new MailError(502, "The mail provider is temporarily unavailable.");
  }
}

export async function providerFetch(url: string, token: string, method = "GET", body?: unknown, extraHeaders?: Record<string, string>): Promise<any> {
  const host = new URL(url).hostname;
  const provider = host === "gmail.googleapis.com" ? "google" : host === "graph.microsoft.com" ? "microsoft" : "other";
  let response: Response;
  try {
    response = await fetch(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, Accept: "application/json", ...extraHeaders }, redirect: "error", signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    diagnostic("provider.request_failed", { provider, method, reason: errorKind(error) });
    throw error;
  }
  if (!response.ok) {
    diagnostic("provider.request_rejected", { provider, method, status: response.status });
    const retryAfter = response.headers.get("retry-after");
    const retryAfterMs = retryAfter
      ? Math.max(0, /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now())
      : undefined;
    throw new MailError([401, 403, 404, 410, 429].includes(response.status) ? response.status : 502,
      response.status === 403 ? "The provider denied mailbox access. Check permissions and reconnect." : "The mail provider could not load messages.",
      Number.isFinite(retryAfterMs) ? retryAfterMs : undefined);
  }
  if (response.status === 204 || response.status === 202) return;
  return response.json();
}
const gmailBase = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
const graphBase = "https://graph.microsoft.com/v1.0/me/messages";
export async function inboxActivity(row: Mailbox, token: string, since: number) {
  const google = row.providerId === "google";
  const graphInbox = "https://graph.microsoft.com/v1.0/me/mailFolders/inbox";
  const params = google
    ? new URLSearchParams({ labelIds: "INBOX", q: `is:unread after:${Math.floor(since / 1000)}`, maxResults: "50", fields: "messages(id)" })
    : new URLSearchParams({
        "$filter": `receivedDateTime ge ${new Date(since).toISOString()} and isRead eq false`,
        "$orderby": "receivedDateTime desc",
        "$select": "id",
        "$top": "50",
      });
  const recent = await providerFetch(`${google ? gmailBase : graphInbox + "/messages"}?${params}`, token);
  // Gmail can return 204 when the field mask excludes every field in an empty page.
  const messages: { id: string }[] = (google ? recent?.messages : recent?.value) ?? [];
  return { ids: messages.map(({ id }) => id) };
}

function decode(value: string) { try { return Buffer.from(value, "base64url").toString("utf8"); } catch { return ""; } }
const gmailSystemLabels = new Set([
  "INBOX", "SENT", "DRAFT", "SPAM", "TRASH", "UNREAD", "STARRED", "IMPORTANT", "CHAT",
  "CATEGORY_PERSONAL", "CATEGORY_SOCIAL", "CATEGORY_PROMOTIONS", "CATEGORY_UPDATES", "CATEGORY_FORUMS",
]);

function graphPeople(items: { emailAddress?: { name?: string; address?: string } }[] | undefined) {
  return (items ?? [])
    .map((item) => {
      const address = item.emailAddress?.address?.trim();
      const name = item.emailAddress?.name?.trim();
      return name || address || "";
    })
    .filter(Boolean);
}

function gmailMessage(data: any, includeBody: boolean): Message {
  const headers = new Map<string, string>((data.payload?.headers ?? []).map((h: any) => [String(h.name).toLowerCase(), String(h.value)]));
  const labelIds: string[] = (data.labelIds ?? []).map(String);
  const sender = parseMailboxAddress(headers.get("from") ?? "");
  const recipients = parseMailboxAddressList(headers.get("to") ?? "");
  const message: Message = {
    id: data.id,
    conversationId: typeof data.threadId === "string" ? data.threadId : undefined,
    internetMessageId: headers.get("message-id")?.trim() || undefined,
    sender: sender.name,
    senderEmail: sender.email,
    to: recipients.map((recipient) => recipient.name),
    subject: headers.get("subject") ?? "(No subject)",
    preview: data.snippet ?? "",
    receivedAt: Number(data.internalDate) > 0 ? new Date(Number(data.internalDate)).toISOString() : "",
    unread: labelIds.includes("UNREAD"),
    starred: labelIds.includes("STARRED"),
    hasAttachments: gmailHasAttachments(data.payload),
    labelIds: labelIds.filter((id) => !gmailSystemLabels.has(id)),
  };
  if (includeBody) {
    const visit = (part: any) => {
      if (!part || gmailPartAttachment(part)) return;
      if (typeof part.body?.data === "string") {
        if (part.mimeType === "text/plain" && message.body === undefined) message.body = decode(part.body.data);
        if (part.mimeType === "text/html" && message.html === undefined) message.html = decode(part.body.data);
      }
      for (const child of part.parts ?? []) visit(child);
    };
    visit(data.payload);
  }
  return message;
}
function graphMessage(data: any, includeBody: boolean): Message {
  const from = data.from?.emailAddress;
  const categories = Array.isArray(data.categories) ? data.categories.map(String) : [];
  const message: Message = {
    id: data.id,
    conversationId: typeof data.conversationId === "string" ? data.conversationId : undefined,
    internetMessageId: typeof data.internetMessageId === "string" ? data.internetMessageId.trim() || undefined : undefined,
    sender: from?.name || from?.address || "Unknown sender",
    senderEmail: typeof from?.address === "string" && from.address.trim() ? from.address.trim() : undefined,
    to: graphPeople(data.toRecipients),
    subject: data.subject || "(No subject)",
    preview: data.bodyPreview ?? "",
    receivedAt: data.receivedDateTime,
    unread: !data.isRead,
    starred: data.flag?.flagStatus === "flagged",
    hasAttachments: data.hasAttachments === true,
    labelIds: categories,
  };
  if (includeBody && data.body?.content) { if (data.body.contentType?.toLowerCase() === "html") message.html = data.body.content; else message.body = data.body.content; }
  return message;
}
async function fetchMessage(row: Mailbox, token: string, id: string, mode: "metadata" | "summary" | "full") {
  if (!validId(id)) throw new MailError(400, "Invalid message ID.");
  const encodedId = encodeURIComponent(id);
  if (row.providerId === "google") {
    // Desktop attachment detection needs the full MIME structure.
    const params = mode === "metadata"
      ? new URLSearchParams([["format", "metadata"], ["metadataHeaders", "From"], ["metadataHeaders", "Subject"]])
      : new URLSearchParams({ format: "full" });
    return providerFetch(`${gmailBase}/${encodedId}?${params}`, token);
  }
  const fields = mode === "metadata"
    ? "id,conversationId,subject,from,isRead,parentFolderId"
    : "id,conversationId,internetMessageId,subject,from,toRecipients,receivedDateTime,isRead,bodyPreview,hasAttachments,flag,categories" + (mode === "full" ? ",body" : "");
  return providerFetch(`${graphBase}/${encodedId}?$select=${fields}`, token);
}

export async function loadMessage(row: Mailbox, token: string, id: string, full = false): Promise<Message> {
  const data = await fetchMessage(row, token, id, full ? "full" : "summary");
  return row.providerId === "google" ? gmailMessage(data, full) : graphMessage(data, full);
}

export function messageSearchResult(message: Message) {
  const date = Date.parse(message.receivedAt);
  return {
    id: message.id,
    threadId: message.conversationId ?? message.id,
    from: { address: message.senderEmail ?? "", name: message.sender },
    subject: message.subject,
    receivedAt: Number.isFinite(date) ? new Date(date).toISOString() : null,
    isRead: !message.unread,
    isStarred: message.starred,
    hasAttachments: message.hasAttachments,
  };
}

export async function readMessageContent(row: Mailbox, headers: Headers | undefined, id: string) {
  const token = await mailActionToken(row, headers, "read");
  const data = await fetchMessage(row, token, id, "full");
  const google = row.providerId === "google";
  if (google) {
    // Gmail can store the message's text parts separately from its MIME tree.
    async function hydrateBodyParts(part: any): Promise<void> {
      if (!part || gmailPartAttachment(part)) return;
      const body = part.body;
      if ((part.mimeType === "text/plain" || part.mimeType === "text/html") &&
        !body?.data && typeof body?.attachmentId === "string" && validId(body.attachmentId)) {
        const url = `${gmailBase}/${encodeURIComponent(id)}/attachments/${encodeURIComponent(body.attachmentId)}`;
        const payload = await providerFetch(url, token);
        if (typeof payload?.data !== "string") throw new MailError(502, "The provider did not return the message body.");
        body.data = payload.data;
      }
      await Promise.all((part.parts ?? []).map(hydrateBodyParts));
    }
    await hydrateBodyParts(data.payload);
  }
  const message = google ? gmailMessage(data, true) : graphMessage(data, true);
  const body = message.body?.trim() ? message.body : message.html ? convert(message.html, {
    wordwrap: false,
    selectors: [
      { selector: "img", format: "skip" },
      { selector: "script", format: "skip" },
      { selector: "style", format: "skip" },
    ],
  }) : message.body ?? "";
  return { ...messageSearchResult(message), to: message.to ?? [], body };
}

export async function readMessageSnapshot(row: Mailbox, headers: Headers | undefined, id: string) {
  if (!validId(id)) throw new MailError(400, "Invalid message ID.");
  const token = await mailActionToken(row, headers, "read");
  const data = await fetchMessage(row, token, id, "metadata");
  const google = row.providerId === "google";
  const message = google ? gmailMessage(data, false) : graphMessage(data, false);
  let archived: boolean;
  let subject: string;
  if (google) {
    const labels: string[] = data.labelIds ?? [];
    archived = !["INBOX", "SPAM", "TRASH", "DRAFT"].some((label) => labels.includes(label));
    subject = data.payload?.headers?.find((header: { name: string }) => header.name.toLowerCase() === "subject")?.value ?? "";
  } else {
    const folder = await providerFetch("https://graph.microsoft.com/v1.0/me/mailFolders/archive?$select=id", token);
    if (typeof folder.id !== "string" || typeof data.parentFolderId !== "string") {
      throw new MailError(502, "Could not determine the message archive state.");
    }
    archived = data.parentFolderId === folder.id;
    subject = data.subject ?? "";
  }
  return {
    id: message.id,
    threadId: message.conversationId ?? message.id,
    from: { address: message.senderEmail ?? "" },
    subject,
    isRead: !message.unread,
    isArchived: archived,
  };
}

export async function loadConversation(row: Mailbox, token: string, messageId: string) {
  const anchor = await loadMessage(row, token, messageId);
  const id = anchor.conversationId;
  if (!id) return [];

  // A message sent to yourself can have separate Inbox and Sent copies.
  const providerIds = new Set([anchor.id]);
  const internetIds = new Set(anchor.internetMessageId ? [anchor.internetMessageId] : []);
  function uniqueRelated(messages: Message[]) {
    return messages.filter((message) => {
      if (providerIds.has(message.id) || (message.internetMessageId && internetIds.has(message.internetMessageId))) return false;
      providerIds.add(message.id);
      if (message.internetMessageId) internetIds.add(message.internetMessageId);
      return true;
    });
  }

  if (row.providerId === "google") {
    const path = `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(id)}?format=full`;
    const thread = await providerFetch(path, token);
    return uniqueRelated((thread.messages ?? []).map((message: unknown) => gmailMessage(message, false)));
  }

  const params = new URLSearchParams({
    "$filter": `conversationId eq '${id.replaceAll("'", "''")}'`,
    "$select": "id,conversationId,internetMessageId,subject,from,receivedDateTime,bodyPreview",
    "$top": "100",
  });
  const messages: Message[] = [];
  let next: string | undefined = `${graphBase}?${params}`;
  const visited = new Set<string>();
  while (next) {
    const url = new URL(next);
    if (url.origin + url.pathname !== graphBase || visited.has(url.href)) {
      throw new MailError(502, "Could not load the conversation.");
    }
    visited.add(url.href);
    const page = await providerFetch(url.href, token);
    messages.push(...(page.value ?? []).map((message: unknown) => graphMessage(message, false)));
    next = page["@odata.nextLink"];
  }
  return uniqueRelated(messages);
}

export async function searchMessages(row: Mailbox, token: string, query: string) {
  const limit = 20;
  if (row.providerId === "google") {
    const params = new URLSearchParams({ q: query, maxResults: String(limit) });
    const page = await providerFetch(`${gmailBase}?${params}`, token);
    const messages = await Promise.all((page.messages ?? []).slice(0, limit).map(async ({ id }: { id: string }) => {
      try {
        return await loadMessage(row, token, id);
      } catch (error) {
        if (error instanceof MailError && error.status === 404) return null;
        throw error;
      }
    }));
    return messages.filter((message): message is Message => message !== null);
  }
  const params = new URLSearchParams({
    "$search": JSON.stringify(query),
    "$top": String(limit),
    "$select": "id,conversationId,subject,from,toRecipients,receivedDateTime,isRead,bodyPreview,hasAttachments,flag,categories",
  });
  const page = await providerFetch(`${graphBase}?${params}`, token);
  return (page.value ?? []).slice(0, limit).map((message: unknown) => graphMessage(message, false)) as Message[];
}

export async function listMessages(row: Mailbox, token: string, requested: number, cursor?: string, folder: MailFolder = "inbox") {
  if (row.providerId === "google") {
    const params = new URLSearchParams({ maxResults: String(requested) });
    if (folder === "drafts") {
      if (cursor) params.set("pageToken", cursor);
      const page = await providerFetch(`${gmailDrafts}?${params}`, token);
      const messages = await Promise.all((page.drafts ?? []).map(async (draft: { id: string; message: { id: string } }) => ({
        ...await loadMessage(row, token, draft.message.id),
        id: draft.id,
        unread: false,
      })));
      return { messages, nextCursor: page.nextPageToken ?? null };
    }
    const query = googleFolders[folder];
    if ("labelIds" in query) params.set("labelIds", query.labelIds);
    else if ("q" in query) params.set("q", query.q);
    if (cursor) params.set("pageToken", cursor);
    const result = await providerFetch(`${gmailBase}?${params}`, token);
    const messages = await Promise.all((result.messages ?? []).map((item: any) => loadMessage(row, token, item.id)));
    return { messages, nextCursor: result.nextPageToken ?? null };
  }
  const params = new URLSearchParams({ "$top": String(requested), "$select": "id,conversationId,subject,from,toRecipients,receivedDateTime,isRead,bodyPreview,hasAttachments,flag,categories", "$orderby": "receivedDateTime desc" });
  if (cursor) {
    try {
      const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
      if (value && typeof value.skiptoken === "string" && value.skiptoken.length <= 3000) params.set("$skiptoken", value.skiptoken);
      else if (value && typeof value.skip === "string" && /^\d{1,10}$/.test(value.skip)) params.set("$skip", value.skip);
      else throw new Error();
    } catch { throw new MailError(400, "Invalid cursor."); }
  }
  const graphQuery = microsoftFolders[folder];
  if ("filter" in graphQuery) params.set("$filter", graphQuery.filter);
  const listUrl = "folder" in graphQuery
    ? `https://graph.microsoft.com/v1.0/me/mailFolders/${graphQuery.folder}/messages?${params}`
    : `https://graph.microsoft.com/v1.0/me/messages?${params}`;
  const result = await providerFetch(listUrl, token);
  const nextUrl = result["@odata.nextLink"] ? new URL(result["@odata.nextLink"]) : null;
  const skiptoken = nextUrl?.searchParams.get("$skiptoken");
  const skip = nextUrl?.searchParams.get("$skip");
  const nextCursor = skiptoken ? Buffer.from(JSON.stringify({ skiptoken })).toString("base64url") : skip ? Buffer.from(JSON.stringify({ skip })).toString("base64url") : null;
  return { messages: (result.value ?? []).map((item: any) => graphMessage(item, false)), nextCursor };
}

export async function listLabeledMessages(
  row: Mailbox, token: string, requested: number, cursor: string | undefined, folder: MailFolder, labelIds: string[],
) {
  const labels = new Set(labelIds);
  if (labels.size > 50 || labelIds.some((id) => !validLabelId(id))) {
    throw new MailError(400, "Invalid label filter.");
  }
  if (!labels.size) return listMessages(row, token, requested, cursor, folder);

  const messages: Message[] = [];
  let nextCursor = cursor ?? null;
  // Bound provider reads per request. A sparse page still carries its continuation.
  for (let page = 0; page < 3; page++) {
    const result = await listMessages(row, token, requested - messages.length, nextCursor ?? undefined, folder);
    messages.push(...result.messages.filter((message: Message) => message.labelIds.some((id) => labels.has(id))));
    if (result.nextCursor && result.nextCursor === nextCursor) throw new MailError(502, "Mailbox pagination did not advance.");
    nextCursor = result.nextCursor;
    if (!nextCursor || messages.length >= requested) break;
  }
  return { messages, nextCursor };
}

export type MessageAction =
  | "read"
  | "unread"
  | "archive"
  | "trash"
  | "star"
  | "unstar"
  | "snooze"
  | "add-label"
  | "remove-label";

export type MessageActionOptions = {
  until?: string;
  labelId?: string;
};

function validLabelId(labelId: string) {
  return labelId.length > 0 && labelId.length <= 256 && !/[\x00-\x1f]/.test(labelId);
}

function validSnoozeUntil(until: string) {
  if (!until || until.length > 40) return false;
  const date = new Date(until);
  return !Number.isNaN(+date) && date.getTime() > Date.now() - 60_000;
}

export async function listLabels(row: Mailbox, token: string): Promise<MailLabel[]> {
  if (row.providerId === "google") {
    const result = await providerFetch("https://gmail.googleapis.com/gmail/v1/users/me/labels", token);
    return (result.labels ?? [])
      .filter((label: any) => label?.type === "user" && typeof label.id === "string" && typeof label.name === "string")
      .map((label: any) => ({ id: label.id, name: label.name }))
      .sort((a: MailLabel, b: MailLabel) => a.name.localeCompare(b.name));
  }
  try {
    const result = await providerFetch("https://graph.microsoft.com/v1.0/me/outlook/masterCategories", token);
    return (result.value ?? [])
      .filter((label: any) => typeof label?.displayName === "string" && label.displayName.trim())
      .map((label: any) => ({ id: label.displayName, name: label.displayName }))
      .sort((a: MailLabel, b: MailLabel) => a.name.localeCompare(b.name));
  } catch (error) {
    if (!(error instanceof MailError) || ![403, 404].includes(error.status)) throw error;
    // Older connections have mail access without permission to read the category catalog.
    const params = new URLSearchParams({
      "$select": "categories",
      "$orderby": "receivedDateTime desc",
      "$top": "100",
    });
    const result = await providerFetch(graphBase + "?" + params, token);
    const names = new Set<string>();
    for (const message of result.value ?? []) {
      for (const name of message.categories ?? []) {
        if (typeof name === "string" && name.trim()) names.add(name);
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b)).map((name) => ({ id: name, name }));
  }
}

export async function changeMessage(row: Mailbox, token: string, id: string, action: MessageAction, options: MessageActionOptions = {}) {
  if (!validId(id)) throw new MailError(400, "Invalid message ID.");
  const path = (row.providerId === "google" ? gmailBase : graphBase) + "/" + encodeURIComponent(id);
  if (action === "snooze") {
    if (!options.until || !validSnoozeUntil(options.until)) throw new MailError(400, "Provide a future snooze time.");
    if (row.providerId === "google") throw new MailError(400, "Snooze isn’t available for Gmail accounts yet.");
    const due = new Date(options.until).toISOString().replace(/\.\d{3}Z$/, "");
    await providerFetch(path, token, "PATCH", {
      flag: {
        flagStatus: "flagged",
        startDateTime: { dateTime: due, timeZone: "UTC" },
        dueDateTime: { dateTime: due, timeZone: "UTC" },
      },
    });
    return;
  }
  if (action === "add-label" || action === "remove-label") {
    if (!options.labelId || !validLabelId(options.labelId)) throw new MailError(400, "Provide a label ID.");
    if (row.providerId === "google") {
      if (gmailSystemLabels.has(options.labelId)) throw new MailError(400, "System labels can’t be applied this way.");
      await providerFetch(path + "/modify", token, "POST", action === "add-label"
        ? { addLabelIds: [options.labelId] }
        : { removeLabelIds: [options.labelId] });
      return;
    }
    const current = await loadMessage(row, token, id, false);
    const next = action === "add-label"
      ? [...new Set([...current.labelIds, options.labelId])]
      : current.labelIds.filter((label) => label !== options.labelId);
    await providerFetch(path, token, "PATCH", { categories: next });
    return;
  }
  type BasicAction = Exclude<MessageAction, "snooze" | "add-label" | "remove-label">;
  const basic = action as BasicAction;
  if (row.providerId === "google") {
    switch (basic) {
      case "trash":
        await providerFetch(path + "/trash", token, "POST", {});
        return;
      case "star":
        await providerFetch(path + "/modify", token, "POST", { addLabelIds: ["STARRED"] });
        return;
      case "unstar":
        await providerFetch(path + "/modify", token, "POST", { removeLabelIds: ["STARRED"] });
        return;
      case "unread":
        await providerFetch(path + "/modify", token, "POST", { addLabelIds: ["UNREAD"] });
        return;
      case "read":
        await providerFetch(path + "/modify", token, "POST", { removeLabelIds: ["UNREAD"] });
        return;
      case "archive":
        await providerFetch(path + "/modify", token, "POST", { removeLabelIds: ["INBOX"] });
        return;
      default: {
        const _exhaustive: never = basic;
        void _exhaustive;
        throw new MailError(400, "Unsupported action.");
      }
    }
  }
  switch (basic) {
    case "archive":
    case "trash":
      await providerFetch(path + "/move", token, "POST", { destinationId: basic === "archive" ? "archive" : "deleteditems" });
      return;
    case "star":
      await providerFetch(path, token, "PATCH", { flag: { flagStatus: "flagged" } });
      return;
    case "unstar":
      await providerFetch(path, token, "PATCH", { flag: { flagStatus: "notFlagged" } });
      return;
    case "read":
    case "unread":
      await providerFetch(path, token, "PATCH", { isRead: basic === "read" });
      return;
    default: {
      const _exhaustive: never = basic;
      void _exhaustive;
      throw new MailError(400, "Unsupported action.");
    }
  }
}

export async function sendMessage(row: Mailbox, token: string, draft: DraftContent, modifyToken?: string) {
  if (row.providerId === "microsoft") {
    if ((draft.files ?? []).reduce((total, file) => total + file.bytes.length, 0) > graphDirectFileLimit) {
      if (!modifyToken) throw new MailError(403, "Reconnect Outlook with draft access to send larger attachments.");
      const { id } = await saveDraft(row, modifyToken, draft);
      await providerFetch(draftPath(row, id) + "/send", token, "POST");
      return;
    }
    await providerFetch("https://graph.microsoft.com/v1.0/me/sendMail", token, "POST", {
      message: {
        subject: draft.subject,
        body: draft.html ? { contentType: "HTML", content: draft.html } : { contentType: "Text", content: draft.body },
        toRecipients: graphRecipients(draft.to),
        ccRecipients: graphRecipients(draft.cc),
        bccRecipients: graphRecipients(draft.bcc),
        ...(draft.files?.length ? { attachments: draft.files.map(graphFile) } : {}),
      },
    });
    return;
  }
  await providerFetch(gmailBase + "/send", token, "POST", { raw: draftMime(draft) });
}

export type OutgoingFile = { name: string; bytes: Buffer };
type DraftContent = { to: string[]; cc?: string[]; bcc?: string[]; subject: string; body: string; html?: string; files?: OutgoingFile[]; retained?: string[] };
const graphDirectFileLimit = 2 * 1024 * 1024;

function graphRecipients(addresses: string[] = []) {
  return addresses.map((address) => ({ emailAddress: { address } }));
}

function graphRecipientLine(recipients: { emailAddress: { address: string } }[] = []) {
  return recipients.map(({ emailAddress }) => emailAddress.address).join(", ");
}

function graphFile(file: OutgoingFile) {
  return {
    "@odata.type": "#microsoft.graph.fileAttachment",
    name: file.name,
    contentType: "application/octet-stream",
    contentBytes: file.bytes.toString("base64"),
  };
}

function encodeMimeBody(bytes: Buffer) {
  return bytes.toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";
}
const gmailDrafts = "https://gmail.googleapis.com/gmail/v1/users/me/drafts";

function draftMime(draft: DraftContent) {
  const encodedSubject = Array.from(draft.subject.matchAll(/.{1,10}/gu), ([part]) =>
    "=?UTF-8?B?" + Buffer.from(part).toString("base64") + "?=").join("\r\n ");
  const textPart = [
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodeMimeBody(Buffer.from(draft.body)),
  ].join("\r\n");
  const alternative = "mailbit-" + crypto.randomUUID();
  const bodyPart = draft.html ? [
    'Content-Type: multipart/alternative; boundary="' + alternative + '"',
    "",
    "--" + alternative,
    textPart,
    "--" + alternative,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodeMimeBody(Buffer.from(draft.html)),
    "--" + alternative + "--",
  ].join("\r\n") : textPart;
  const boundary = "mailbit-" + crypto.randomUUID();
  const files = draft.files ?? [];
  const parts = files.length ? [
    'Content-Type: multipart/mixed; boundary="' + boundary + '"',
    "",
    "--" + boundary,
    bodyPart,
    ...files.flatMap((file) => [
      "--" + boundary,
      "Content-Type: application/octet-stream",
      "Content-Disposition: attachment; filename*=UTF-8''" +
        encodeURIComponent(file.name).replace(/[!'()*]/g, (char) => "%" + char.charCodeAt(0).toString(16)),
      "Content-Transfer-Encoding: base64",
      "",
      encodeMimeBody(file.bytes),
    ]),
    "--" + boundary + "--",
  ] : [bodyPart];
  const mime = [
    ...(draft.to.length ? ["To: " + draft.to.join(",\r\n ")] : []),
    ...(draft.cc?.length ? ["Cc: " + draft.cc.join(",\r\n ")] : []),
    ...(draft.bcc?.length ? ["Bcc: " + draft.bcc.join(",\r\n ")] : []),
    "Subject: " + encodedSubject,
    "MIME-Version: 1.0",
    ...parts,
    "",
  ].join("\r\n");
  return Buffer.from(mime).toString("base64url");
}

function draftPath(row: Mailbox, id: string) {
  if (!validId(id)) throw new MailError(400, "Invalid draft ID.");
  return (row.providerId === "google" ? gmailDrafts : graphBase) + "/" + encodeURIComponent(id);
}

export async function loadDraft(row: Mailbox, token: string, id: string) {
  const path = draftPath(row, id);
  if (row.providerId === "google") {
    const { message } = await providerFetch(path + "?format=full", token);
    const headers = new Map<string, string>((message.payload?.headers ?? []).map(
      (header: { name: string; value: string }) => [header.name.toLowerCase(), header.value],
    ));
    const parsed = gmailMessage(message, true);
    const parts = gmailAttachmentParts(message.payload, message.id);
    const inlineBody = (part: any, type: string) => part?.mimeType === type && !part.body?.attachmentId && !gmailPartAttachment(part);
    const simpleBody = (part: any) => inlineBody(part, "text/plain") ||
      (part?.mimeType === "multipart/alternative" && part.parts?.length === 2 &&
        inlineBody(part.parts[0], "text/plain") && inlineBody(part.parts[1], "text/html") &&
        parsed.html !== undefined && sanitizeComposeHtml(parsed.html) === parsed.html);
    const simpleMixed = message.payload?.mimeType === "multipart/mixed" &&
      simpleBody(message.payload.parts?.[0]) &&
      message.payload.parts.slice(1).every((part: any, index: number) =>
        !part.parts?.length && parts.some(({ info }) => info.kind === "file" && info.id === message.id + ":0." + (index + 1)));

    return {
      id, to: headers.get("to") ?? "", cc: headers.get("cc") ?? "", bcc: headers.get("bcc") ?? "", subject: headers.get("subject") ?? "", body: parsed.body ?? "", html: parsed.html ? sanitizeComposeHtml(parsed.html) : undefined,
      attachments: parts.map(({ info }) => info),
      messageId: message.id as string,
      editable: (simpleBody(message.payload) || simpleMixed) &&
        !headers.has("in-reply-to") && !headers.has("references") && !headers.has("reply-to"),
    };
  }
  const data = await providerFetch(path + "?$select=isDraft,toRecipients,ccRecipients,bccRecipients,replyTo,subject,body,hasAttachments", token);
  if (!data.isDraft) throw new MailError(404, "Draft not found.");
  const attachments = data.hasAttachments ? await listAttachments(row, token, id) : [];
  const bodyType = data.body?.contentType?.toLowerCase();
  const content = typeof data.body?.content === "string" ? data.body.content : "";
  const htmlBody = bodyType === "html" ? (content.match(/<body(?:\s[^>]*)?>([\s\S]*?)<\/body>/i)?.[1] ?? content).trim() : undefined;
  const html = htmlBody === undefined ? undefined : sanitizeComposeHtml(htmlBody);
  return {
    attachments, messageId: id,
    id, to: graphRecipientLine(data.toRecipients), cc: graphRecipientLine(data.ccRecipients), bcc: graphRecipientLine(data.bccRecipients),
    subject: data.subject ?? "", body: bodyType === "text" ? content : "", html,
    editable: (bodyType === "text" || (html !== undefined && html === htmlBody)) && attachments.every(({ kind }) => kind === "file") &&
      !data.replyTo?.length,
  };
}

export async function saveDraft(row: Mailbox, token: string, draft: DraftContent, id?: string, sendToken?: string) {
  const path = id === undefined ? (row.providerId === "google" ? gmailDrafts : graphBase) : draftPath(row, id);
  const previous = id === undefined ? undefined : await loadDraft(row, token, id);
  if (previous && (!previous.editable || (previous.html && draft.html === undefined) ||
    (previous.cc && draft.cc === undefined) || (previous.bcc && draft.bcc === undefined))) {
    throw new MailError(400, "Open this draft in your mail provider to preserve its original content.");
  }
  const retained = draft.retained ?? previous?.attachments.map(({ id }) => id) ?? [];
  if (new Set(retained).size !== retained.length ||
    retained.some((id) => !previous?.attachments.some((attachment) => attachment.id === id && attachment.kind === "file"))) {
    throw new MailError(400, "The draft attachments changed. Reopen the draft and try again.");
  }
  if ((draft.files ?? []).reduce((total, file) => total + file.bytes.length, 0) +
    (previous?.attachments ?? []).filter(({ id }) => retained.includes(id)).reduce((total, file) => total + file.size, 0)
    > 20 * 1024 * 1024) {
    throw new MailError(413, "Attachments can total up to 20 MiB.");
  }
  if (row.providerId === "google") {
    const files = [...(draft.files ?? [])];
    if (previous && retained.length) {
      const sourcePath = attachmentPath(row, previous.messageId);
      const source = await providerFetch(sourcePath + "?format=full", token);
      const parts = gmailAttachmentParts(source.payload, source.id);
      for (const attachment of previous.attachments.filter(({ id }) => retained.includes(id))) {
        const entry = parts.find(({ info }) => info.id === attachment.id);
        if (!entry) throw new MailError(409, "The draft attachments changed. Reopen the draft and try again.");
        files.push({ name: attachment.name, bytes: await gmailAttachmentBytes(sourcePath, token, entry) });
      }
    }
    const message = { raw: draftMime({ ...draft, files }) };
    if (sendToken && id !== undefined) {
      await providerFetch(gmailDrafts + "/send", token, "POST", { id, message });
      return { id };
    }
    const saved = await providerFetch(path, token, id === undefined ? "POST" : "PUT", { message });
    return { id: saved.id as string };
  }
  const saved = await providerFetch(path, token, id === undefined ? "POST" : "PATCH", {
    subject: draft.subject,
    body: draft.html ? { contentType: "HTML", content: draft.html } : { contentType: "Text", content: draft.body },
    toRecipients: graphRecipients(draft.to),
    ccRecipients: graphRecipients(draft.cc),
    bccRecipients: graphRecipients(draft.bcc),
  });
  const savedId = (id ?? saved.id) as string;
  const savedPath = draftPath(row, savedId);
  const added: string[] = [];
  try {
    for (const file of draft.files ?? []) added.push(await addGraphDraftAttachment(savedPath, token, file));
    for (const attachment of previous?.attachments ?? []) {
      if (!retained.includes(attachment.id)) {
        await providerFetch(savedPath + "/attachments/" + encodeURIComponent(attachment.id), token, "DELETE");
      }
    }
  } catch (error) {
    if (id === undefined) await providerFetch(savedPath, token, "DELETE").catch(() => {});
    else await Promise.allSettled(added.map((attachmentId) =>
      providerFetch(savedPath + "/attachments/" + encodeURIComponent(attachmentId), token, "DELETE")));
    throw error;
  }
  if (sendToken && id !== undefined) await providerFetch(path + "/send", sendToken, "POST");
  return { id: savedId };

}

async function addGraphDraftAttachment(path: string, token: string, file: OutgoingFile): Promise<string> {
  if (file.bytes.length < 3 * 1024 * 1024) {
    const result = await providerFetch(path + "/attachments", token, "POST", graphFile(file));
    return result.id;
  }
  const session = await providerFetch(path + "/attachments/createUploadSession", token, "POST", {
    AttachmentItem: { attachmentType: "file", name: file.name, size: file.bytes.length },
  });
  const uploadUrl = new URL(session.uploadUrl);
  if (uploadUrl.protocol !== "https:" || uploadUrl.username || uploadUrl.password ||
    !["outlook.office.com", "outlook.office365.com", "outlook.live.com"].includes(uploadUrl.hostname)) {
    throw new MailError(502, "Outlook returned an invalid attachment upload destination.");
  }
  const chunkSize = 10 * 320 * 1024;
  for (let start = 0; start < file.bytes.length; start += chunkSize) {
    const end = Math.min(start + chunkSize, file.bytes.length);
    const response = await fetch(uploadUrl, {
      method: "PUT", redirect: "error", signal: AbortSignal.timeout(30_000),
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(end - start),
        "Content-Range": "bytes " + start + "-" + (end - 1) + "/" + file.bytes.length,
      },
      body: Uint8Array.from(file.bytes.subarray(start, end)),
    });
    if (!response.ok) throw new MailError(502, "Outlook could not save the attachment.");
    if (end === file.bytes.length) {
      const location = response.headers.get("Location");
      const attachmentId = location && (
        /\/attachments\('([^']+)'\)\/?$/i.exec(location)?.[1] ??
        /\/attachments\/([^/?#]+)\/?$/i.exec(location)?.[1]
      );
      if (attachmentId) return decodeURIComponent(attachmentId);
      throw new MailError(502, "Outlook did not confirm the uploaded attachment.");
    }
  }
  throw new MailError(502, "Outlook did not finish the upload.");
}

export async function deleteDraft(row: Mailbox, token: string, id: string) {
  if (row.providerId === "microsoft") await loadDraft(row, token, id);
  await providerFetch(draftPath(row, id), token, "DELETE");
}

type AttachmentInfo = {
  id: string;
  name: string;
  size: number;
  mediaType: string;
  kind: "file" | "inline" | "provider";
  contentId?: string;
  providerUrl?: string;
};

function gmailPartAttachment(part: any) {
  const headers = new Map<string, string>((part.headers ?? []).map(({ name, value }: any) => [name.toLowerCase(), value]));
  const contentId = headers.get("content-id")?.replace(/^<|>$/g, "");
  const disposition = headers.get("content-disposition") ?? "";
  const attachment = /^\s*attachment\b/i.test(disposition);
  if (!part.filename && !contentId && !attachment) return;
  return { contentId, kind: !attachment && (contentId || /^\s*inline\b/i.test(disposition)) ? "inline" : "file" } as const;
}

function gmailAttachmentParts(payload: any, messageId: string) {
  const entries: { info: AttachmentInfo; body: any }[] = [];
  const visit = (part: any, id: string) => {
    if (!part) return;
    const attachment = gmailPartAttachment(part);
    if (attachment && part.body) {
      entries.push({
        info: {
          id: messageId + ":" + id, name: part.filename || "Attachment", size: part.body.size ?? 0,
          mediaType: part.mimeType || "application/octet-stream",
          ...attachment,
        },
        body: part.body,
      });
      return;
    }
    part.parts?.forEach((child: any, index: number) => visit(child, id + "." + index));
  };
  visit(payload, "0");
  return entries;
}

function isGraphFileAttachment(item: { "@odata.type"?: string }) {
  return item["@odata.type"]?.replace(/^#/, "") === "microsoft.graph.fileAttachment";
}

function attachmentPath(row: Mailbox, id: string) {
  if (!validId(id)) throw new MailError(400, "Invalid message ID.");
  return (row.providerId === "google" ? gmailBase : graphBase) + "/" + encodeURIComponent(id);
}

export async function listAttachments(row: Mailbox, token: string, id: string): Promise<AttachmentInfo[]> {
  const path = attachmentPath(row, id);
  if (row.providerId === "google") {
    const message = await providerFetch(path + "?format=full", token);
    return gmailAttachmentParts(message.payload, message.id).map(({ info }) => info);
  }
  const query = "?$select=id,name,size,contentType,isInline";
  const attachments: AttachmentInfo[] = [];
  let page = path + "/attachments" + query;
  let providerUrl: string | undefined;
  const visited = new Set<string>();
  while (page && !visited.has(page)) {
    visited.add(page);
    const result = await providerFetch(page, token);
    for (const item of result.value ?? []) {
      const isFile = isGraphFileAttachment(item);
      const inlineFile = isFile && item.isInline;
      const contentId = inlineFile && !item.contentId && validId(item.id)
        ? (await providerFetch(path + "/attachments/" + encodeURIComponent(item.id), token)).contentId
        : item.contentId;
      if (!isFile && providerUrl === undefined) {
        const message = await providerFetch(path + "?$select=webLink", token);
        providerUrl = message.webLink ?? "";
      }
      attachments.push({
        id: item.id, name: item.name || "Attachment", size: item.size ?? 0,
        mediaType: item.contentType || "application/octet-stream",
        kind: isFile ? (item.isInline ? "inline" : "file") : "provider",
        contentId: typeof contentId === "string" ? contentId.replace(/^<|>$/g, "") : undefined,
        providerUrl: isFile ? undefined : providerUrl,
      });
    }
    const next = result["@odata.nextLink"];
    page = "";
    if (typeof next === "string") {
      const target = new URL(next);
      const expected = new URL(path + "/attachments");
      if (target.origin === expected.origin && !target.username && !target.password &&
        decodeURIComponent(target.pathname) === decodeURIComponent(expected.pathname)) page = target.href;
    }
  }
  return attachments;
}

export async function downloadAttachment(row: Mailbox, token: string, id: string, attachmentId: string) {
  const path = attachmentPath(row, id);
  if (!validId(attachmentId)) throw new MailError(400, "Invalid attachment ID.");
  if (row.providerId === "google") {
    const message = await providerFetch(path + "?format=full", token);
    const entry = gmailAttachmentParts(message.payload, message.id).find(({ info }) => info.id === attachmentId);
    if (!entry) throw new MailError(404, "Attachment not found.");
    return new Response(Uint8Array.from(await gmailAttachmentBytes(path, token, entry)));
  }
  const endpoint = path + "/attachments/" + encodeURIComponent(attachmentId);
  const metadata = await providerFetch(endpoint + "?$select=id", token);
  if (!isGraphFileAttachment(metadata)) throw new MailError(404, "Open this attachment in Outlook.");
  const response = await fetch(endpoint + "/$value", {
    headers: { Authorization: "Bearer " + token },
    redirect: "error",
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new MailError(502, "Could not download the attachment from Outlook.");
  return new Response(response.body);
}

async function gmailAttachmentBytes(path: string, token: string, entry: ReturnType<typeof gmailAttachmentParts>[number]) {
  const data = entry.body.attachmentId
    ? (await providerFetch(path + "/attachments/" + encodeURIComponent(entry.body.attachmentId), token)).data
    : entry.body.data;
  if (typeof data !== "string" && entry.info.size !== 0) throw new MailError(502, "Attachment data is unavailable.");
  return Buffer.from(data ?? "", "base64url");
}

export function mailActionToken(row: Mailbox, headers: Headers | undefined, capability: Capability) {
  return headers ? providerToken(row, headers, capability) : offlineProviderToken(row, capability);
}

export async function mutateMessage(row: Mailbox, headers: Headers | undefined, id: string, action: MessageAction, options?: MessageActionOptions) {
  if (!validId(id)) throw new MailError(400, "Invalid message ID.");
  return changeMessage(row, await mailActionToken(row, headers, "modify"), id, action, options);
}

export function parseDraftContent(input: unknown, allowEmpty = false) {
  const { to, cc, bcc, subject, body, html } = (input ?? {}) as Record<string, unknown>;
  const email = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
  const validRecipients = (addresses: unknown): addresses is string[] =>
    Array.isArray(addresses) && addresses.length <= 25 &&
    addresses.every((address) => typeof address === "string" && address.length <= 254 && !/\s/.test(address) && email.test(address));
  if (!validRecipients(to) || (cc !== undefined && !validRecipients(cc)) || (bcc !== undefined && !validRecipients(bcc))) {
    throw new MailError(400, "Provide valid To, Cc, and Bcc recipients.");
  }
  const count = to.length + (cc?.length ?? 0) + (bcc?.length ?? 0);
  if ((!allowEmpty && count === 0) || count > 25 ||
    typeof subject !== "string" || subject.length > 250 || /[\x00-\x1f]/.test(subject) ||
    typeof body !== "string" || body.length > 100_000) {
    throw new MailError(400, "Provide valid recipients, subject, and plain text body.");
  }
  if (html !== undefined && (typeof html !== "string" || html.length > 200_000)) {
    throw new MailError(400, "The formatted message is too large or invalid.");
  }
  return { to, cc, bcc, subject, body, html: typeof html === "string" ? sanitizeComposeHtml(html) : undefined };
}

export async function createDraft(row: Mailbox, headers: Headers | undefined, content: DraftContent) {
  return saveDraft(row, await mailActionToken(row, headers, "modify"), content);
}
