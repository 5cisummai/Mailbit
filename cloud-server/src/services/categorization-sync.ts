import { enqueueIncomingRuleRuns } from "./rule-jobs";
import type { EmailSnapshot } from "@mailbit/capabilities";
import { enqueueMailEmbeddings } from "./semantic-mail";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { mailRule, categorizationMailbox as mailbox, categorizationSync as sync, categorizationView as view } from "../db/app-schema";
import { account } from "../db/auth-schema";
import { db } from "../db/client";
import { queueSummaries, scheduleBackfills } from "./categorization-jobs";
import type { Summary } from "./categorization";
import { loadMessage, MailError, offlineProviderToken, providerFetch, validId, type Mailbox } from "./mail";
import { asMailbox } from "./mailbox-oauth";

const gmail = "https://gmail.googleapis.com/gmail/v1/users/me";
const graph = "https://graph.microsoft.com/v1.0";
const deltaPath = "/v1.0/me/mailFolders/inbox/messages/delta";
const deltaStart = "https://graph.microsoft.com" + deltaPath + "?changeType=created&$select=id,conversationId,from,subject,bodyPreview";
const fifteenMinutes = 15 * 60_000;
const day = 24 * 60 * 60_000;

export function incomingSyncEnabled() {
  return process.env.CATEGORIZATION_INCOMING_SYNC === "true";
}

const activeRules = sql`exists (select 1 from ${mailRule} where ${mailRule.mailboxId} = ${mailbox.mailboxId} and ${mailRule.enabled})`;
const syncNeeded = sql`(${mailbox.generation} is not null or ${activeRules})`;

function outlookClientState(mailboxId: string) {
  const secret = process.env.CATEGORIZATION_WEBHOOK_SECRET;
  if (!secret || secret.length < 32) throw new Error("CATEGORIZATION_WEBHOOK_SECRET must be at least 32 characters");
  return createHmac("sha256", secret).update(mailboxId).digest("hex");
}

export async function requestGmailSync(address: string) {
  await db.update(sync).set({
    requested: true,
    availableAt: sql`case when ${sync.lease} is null and ${sync.error} is null then now() else ${sync.availableAt} end`,
  }).where(and(eq(sync.address, address.toLowerCase()), sql`${sync.subscriptionId} is null and exists (select 1 from ${mailbox} where ${mailbox.mailboxId} = ${sync.mailboxId} and ${syncNeeded})`));
}

export async function requestOutlookSync(subscriptionId: string, clientState: string, lifecycle?: string) {
  const rows = await db.select({ id: sync.mailboxId })
    .from(sync).innerJoin(mailbox, eq(mailbox.mailboxId, sync.mailboxId)).where(and(eq(sync.subscriptionId, subscriptionId), syncNeeded));
  for (const row of rows) {
    const expected = outlookClientState(row.id);
    if (!/^[a-f0-9]{64}$/.test(clientState) || !timingSafeEqual(Buffer.from(expected), Buffer.from(clientState))) continue;
    await db.update(sync).set({
      requested: true,
      availableAt: sql`case when ${sync.lease} is null and ${sync.error} is null then now() else ${sync.availableAt} end`,
      ...(lifecycle === "subscriptionRemoved" || lifecycle === "reauthorizationRequired" ? { expiresAt: new Date(0) } : {}),
    }).where(and(eq(sync.mailboxId, row.id), eq(sync.subscriptionId, subscriptionId)));
  }
}

type SyncJob = typeof sync.$inferSelect;
type ChangePage = {
  summaries: Summary[];
  received?: EmailSnapshot[];
  checkpoint: string | null;
  pageCursor: string | null;
  initializing: boolean;
  recoveryBackfill: boolean;
};

async function gmailWatch(token: string, job: SyncJob) {
  const topicName = process.env.CATEGORIZATION_GMAIL_TOPIC;
  if (!topicName) throw new Error("CATEGORIZATION_GMAIL_TOPIC is required");
  const profile = job.address ? null : await providerFetch(gmail + "/profile", token);
  const result = await providerFetch(gmail + "/watch", token, "POST", { topicName, labelIds: ["INBOX"], labelFilterBehavior: "include" });
  if (typeof result.historyId !== "string" || !Number.isFinite(Number(result.expiration))) throw new Error("Invalid Gmail watch response");
  return {
    address: job.address ?? String(profile.emailAddress).toLowerCase(),
    expiresAt: new Date(Number(result.expiration)),
    initialCheckpoint: result.historyId as string,
  };
}

async function gmailChanges(row: Mailbox, token: string, job: SyncJob): Promise<ChangePage> {
  const params = new URLSearchParams({ startHistoryId: job.checkpoint!, labelId: "INBOX", maxResults: "50" });
  params.append("historyTypes", "messageAdded");
  params.append("historyTypes", "labelAdded");
  if (job.pageCursor) params.set("pageToken", job.pageCursor);
  const result = await providerFetch(gmail + "/history?" + params, token);
  const ids = new Set<string>();
  const receivedIds = new Set<string>();
  for (const entry of result.history ?? []) {
    for (const added of entry.messagesAdded ?? []) {
      if (validProviderId(added.message?.id)) {
        ids.add(added.message.id);
        receivedIds.add(added.message.id);
      }
    }
    for (const added of entry.labelsAdded ?? []) {
      if (added.labelIds?.includes("INBOX") && validProviderId(added.message?.id)) ids.add(added.message.id);
    }
  }
  const summaries: Summary[] = [];
  const received: EmailSnapshot[] = [];
  const messageIds = [...ids];
  for (let offset = 0; offset < messageIds.length; offset += 4) {
    const batch = await Promise.all(messageIds.slice(offset, offset + 4).map(async (id) => {
      try {
        return await loadMessage(row, token, id);
      } catch (error) {
        if (error instanceof MailError && error.status === 404) return null;
        throw error;
      }
    }));
    for (const message of batch) {
      if (!message) continue;
      summaries.push(message);
      if (receivedIds.has(message.id)) received.push({
        id: message.id, threadId: message.conversationId ?? message.id,
        from: { address: message.senderEmail ?? "" }, subject: message.subject,
      });
    }
  }
  const pageCursor = result.nextPageToken ?? null;
  if (!pageCursor && typeof result.historyId !== "string") throw new Error("Missing Gmail history checkpoint");
  return { summaries, received, checkpoint: pageCursor ? job.checkpoint : result.historyId, pageCursor, initializing: false, recoveryBackfill: false };
}

function validProviderId(value: unknown): value is string {
  return typeof value === "string" && validId(value);
}

async function outlookWatch(token: string, job: SyncJob) {
  const expirationDateTime = new Date(Date.now() + 2 * day).toISOString();
  if (job.subscriptionId) {
    try {
      const renewed = await providerFetch(graph + "/subscriptions/" + encodeURIComponent(job.subscriptionId), token, "PATCH", { expirationDateTime });
      return { subscriptionId: job.subscriptionId, expiresAt: new Date(renewed?.expirationDateTime ?? expirationDateTime) };
    } catch (error) {
      if (!(error instanceof MailError) || ![404, 410].includes(error.status)) throw error;
    }
  }
  const origin = new URL(process.env.CATEGORIZATION_WEBHOOK_ORIGIN ?? "");
  if (origin.protocol !== "https:") throw new Error("Categorization webhook origin must use HTTPS");
  const notificationUrl = new URL("/webhooks/categorization/outlook", origin).href;
  const created = await providerFetch(graph + "/subscriptions", token, "POST", {
    changeType: "created",
    resource: "me/mailFolders('inbox')/messages",
    notificationUrl,
    lifecycleNotificationUrl: notificationUrl,
    expirationDateTime,
    clientState: outlookClientState(job.mailboxId),
  });
  if (!validProviderId(created.id)) throw new Error("Invalid Graph subscription response");
  return { subscriptionId: created.id, expiresAt: new Date(created.expirationDateTime ?? expirationDateTime) };
}

function graphCursor(value: string) {
  const url = new URL(value);
  if (url.origin !== "https://graph.microsoft.com" || url.username || url.password ||
    !/^\/v1\.0\/(?:me|users\/[^/]+)\/mailFolders(?:\/inbox|\('[^/]*'\)|\/[^/]+)\/messages\/delta$/i.test(url.pathname)) {
    throw new Error("Invalid Graph delta cursor");
  }
  return url.href;
}

async function outlookChanges(token: string, job: SyncJob): Promise<ChangePage> {
  const url = job.pageCursor ?? job.checkpoint ?? deltaStart;
  const result = await providerFetch(graphCursor(url), token, "GET", undefined, { Prefer: "odata.maxpagesize=50" });
  const pageCursor = result["@odata.nextLink"] ? graphCursor(result["@odata.nextLink"]) : null;
  const checkpoint = pageCursor ? job.checkpoint : graphCursor(result["@odata.deltaLink"]);
  const received: EmailSnapshot[] = [];
  const summaries = job.initializing ? [] : (result.value ?? []).flatMap((message: {
    id: unknown; "@removed"?: unknown; conversationId?: string;
    from?: { emailAddress?: { name?: string; address?: string } }; subject?: string; bodyPreview?: string;
  }): Summary[] => {
    if (message["@removed"] || !validProviderId(message.id)) return [];
    received.push({
      id: message.id, threadId: message.conversationId ?? message.id,
      from: { address: message.from?.emailAddress?.address ?? "" }, subject: message.subject ?? "",
    });
    return [{
      id: message.id, sender: message.from?.emailAddress?.name ?? message.from?.emailAddress?.address ?? "Unknown sender",
      subject: message.subject ?? "(No subject)", preview: message.bodyPreview ?? "",
    }];
  });
  return { summaries, received, checkpoint, pageCursor, initializing: job.initializing && !!pageCursor, recoveryBackfill: job.initializing && !pageCursor };
}

export async function runIncomingSyncOnce(tokenFor: typeof offlineProviderToken = offlineProviderToken) {
  if (!incomingSyncEnabled()) return false;
  const lease = crypto.randomUUID();
  const claimed = await db.transaction(async (tx) => {
    await tx.execute(sql`insert into categorization_sync (mailbox_id)
      select mailbox_id from categorization_mailbox where ${syncNeeded}
      and not exists (select 1 from categorization_sync where categorization_sync.mailbox_id = categorization_mailbox.mailbox_id)
      on conflict do nothing`);
    const [next] = await tx.select({ job: sync, row: account, generation: mailbox.generation })
      .from(sync).innerJoin(mailbox, eq(mailbox.mailboxId, sync.mailboxId))
      .innerJoin(account, eq(account.id, sync.mailboxId))
      .where(sql`${sync.availableAt} <= now() and ${syncNeeded}`)
      .orderBy(sync.availableAt).limit(1).for("update", { of: sync, skipLocked: true });
    if (next) await tx.update(sync).set({ lease, requested: false, availableAt: sql`now() + interval '5 minutes'` })
      .where(eq(sync.mailboxId, next.job.mailboxId));
    return next;
  });
  if (!claimed) return false;
  const { job, generation } = claimed;
  const owned = and(eq(sync.mailboxId, job.mailboxId), eq(sync.lease, lease));
  try {
    const row = asMailbox(claimed.row);
    if (!row) throw new MailError(404, "Mailbox not found.");
    const token = await tokenFor(row);
    const fetchedAt = Date.now();
    let page: ChangePage;
    if (row.providerId === "google") {
      if (!job.checkpoint || !job.expiresAt || job.expiresAt.getTime() < Date.now() + day) {
        const watch = await gmailWatch(token, job);
        const [saved] = await db.update(sync).set({ address: watch.address, expiresAt: watch.expiresAt }).where(owned).returning();
        if (!saved) return true;
        page = job.checkpoint ? await gmailChanges(row, token, job) : {
          summaries: [], checkpoint: watch.initialCheckpoint, pageCursor: null, initializing: false, recoveryBackfill: true,
        };
      } else {
        page = await gmailChanges(row, token, job);
      }
    } else {
      if (!job.expiresAt || job.expiresAt.getTime() < Date.now() + day) {
        const watch = await outlookWatch(token, job);
        const [saved] = await db.update(sync).set(watch).where(owned).returning();
        if (!saved) return true;
      }
      page = await outlookChanges(token, job);
    }
    const indexed = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(mailbox).where(eq(mailbox.mailboxId, job.mailboxId)).for("update");
      if (current?.generation !== generation) return;
      const { summaries, received, recoveryBackfill, ...checkpoint } = page;
      const [saved] = await tx.update(sync).set({
        ...checkpoint, error: null, lease: null,
        availableAt: sql`case when ${sync.requested} or ${!!page.pageCursor} then now() else now() + interval '15 minutes' end`,
      }).where(owned).returning();
      if (!saved) return;
      await enqueueIncomingRuleRuns(tx, job.mailboxId, received ?? [], new Date(fetchedAt));
      if (!generation) return;
      const versions = await tx.select({ version: view.version }).from(view).where(eq(view.mailboxId, job.mailboxId));
      if (recoveryBackfill) {
        // Restart existing discovery so it includes messages received during cursor initialization.
        await tx.execute(sql`delete from categorization_backfill where mailbox_id = ${job.mailboxId}`);
        await scheduleBackfills(tx, job.mailboxId, versions);
      }
      await queueSummaries(tx, job.mailboxId, versions, summaries, true, fetchedAt);
      return summaries;
    });
    if (indexed) await enqueueMailEmbeddings(job.mailboxId, indexed, true);
  } catch (error) {
    const status = error instanceof MailError ? error.status : undefined;
    const expired = (status === 404 || status === 410) && !!(job.checkpoint || job.pageCursor);
    await db.update(sync).set({
      ...(expired ? { checkpoint: null, pageCursor: null, initializing: true } : {}),
      error: expired ? null : status === 401 || status === 403 ? "reconnect" : "retrying",
      lease: null,
      availableAt: expired ? sql`now()` : new Date(Date.now() + Math.max(fifteenMinutes, error instanceof MailError ? error.retryAfterMs ?? 0 : 0)),
    }).where(owned);
  }
  return true;
}
