import { enqueueMailEmbeddings } from "./semantic-mail";
import { accountReference, diagnostic, diagnosticError } from "../lib/diagnostics";
import { captureCloudEvent } from "../lib/analytics";
import { readPayload, removePayloads, savePayload } from "./categorization-payloads";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { account } from "../db/auth-schema";
import { listMessages, MailError, offlineProviderToken, validId } from "./mail";
import { db } from "../db/client";
import { mailRule, categorizationBackfill as backfill, categorizationSync as sync, categorizationItem as item, categorizationMailbox as mailbox, categorizationOverride as override, categorizationView as view } from "../db/app-schema";
import { actionCategories, boundedSummary, classify, defaultCategories, fallbackCategory, titleCaseCategory, type Category, type CategoryDefinition, type Summary } from "./categorization";
import { BillingError } from "./billing";
import { asMailbox } from "./mailbox-oauth";

const actionViewPrompt = "builtin:action";

// All changes to a mailbox's enabled state and queue are serialized on this row.
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function lockMailbox(tx: Transaction, mailboxId: string) {
  await tx.insert(mailbox).values({ mailboxId }).onConflictDoNothing();
  const [row] = await tx.select().from(mailbox).where(eq(mailbox.mailboxId, mailboxId)).for("update");
  await tx.insert(view).values({ mailboxId, version: 1 }).onConflictDoNothing();
  return row!;
}

export async function beginCategorization(mailboxId: string) {
  return db.transaction(async (tx) => {
    const row = await lockMailbox(tx, mailboxId);
    if (row.generation) return null;
    const generation = crypto.randomUUID();
    await tx.update(mailbox).set({ generation, revision: crypto.randomUUID() }).where(eq(mailbox.mailboxId, mailboxId));
    const versions = await tx.select({ version: view.version }).from(view).where(eq(view.mailboxId, mailboxId));
    await scheduleBackfills(tx, mailboxId, versions);
    return generation;
  });
}

export async function stopCategorization(mailboxId: string, { clearResults = false } = {}) {
  await db.transaction(async (tx) => {
    await lockMailbox(tx, mailboxId);
    await tx.update(mailbox).set({ generation: null, revision: crypto.randomUUID() }).where(eq(mailbox.mailboxId, mailboxId));
    await tx.delete(backfill).where(eq(backfill.mailboxId, mailboxId));
    await tx.update(sync).set({
      checkpoint: null, pageCursor: null, initializing: true, requested: true,
      availableAt: sql`now()`, lease: null, error: null,
    }).where(and(eq(sync.mailboxId, mailboxId), sql`not exists (select 1 from ${mailRule} where ${mailRule.mailboxId} = ${mailboxId} and ${mailRule.enabled})`));
    const removed = await tx.delete(item).where(and(
      eq(item.mailboxId, mailboxId), clearResults ? undefined : sql`${item.category} is null`,
    )).returning({ id: item.payloadId });
    if (clearResults) await tx.delete(override).where(eq(override.mailboxId, mailboxId));
    await removePayloads(removed.map(({ id }) => id));
  });
}

export async function scheduleBackfills(tx: Transaction, mailboxId: string, versions: { version: number }[]) {
  if (versions.length) await tx.insert(backfill).values(versions.map(({ version }) => ({ mailboxId, version }))).onConflictDoNothing();
}

export async function queueSummaries(tx: Transaction, mailboxId: string, versions: { version: number }[], summaries: Summary[], incoming: boolean, fetchedAt = Date.now()) {
  const unique = [...new Map(summaries.map((message) => [message.id, message])).values()];
  if (!unique.length) return;
  for (const { version } of versions) {
    const overrides = await tx.select({ id: override.messageId }).from(override)
      .where(and(eq(override.mailboxId, mailboxId), eq(override.version, version), inArray(override.messageId, unique.map(({ id }) => id))));
    const overridden = new Set(overrides.map(({ id }) => id));
    const expiresAt = new Date(fetchedAt + 2 * 60 * 60_000);
    const pending = unique.filter(({ id }) => !overridden.has(id));
    if (!pending.length || expiresAt.getTime() <= Date.now()) continue;
    const inserted = await tx.insert(item).values(pending.map(({ id }) => ({
      mailboxId, messageId: id, version, payloadId: crypto.randomUUID(), incoming, expiresAt,
    }))).onConflictDoNothing().returning({ id: item.messageId, payloadId: item.payloadId });
    const summariesById = new Map(pending.map((message) => [message.id, message]));
    await Promise.all(inserted.map(({ id, payloadId }) =>
      savePayload(payloadId!, boundedSummary(summariesById.get(id)!), expiresAt)));
    if (incoming) await tx.update(item).set({ incoming: true }).where(and(
      eq(item.mailboxId, mailboxId), eq(item.version, version),
      inArray(item.messageId, pending.map(({ id }) => id)),
      sql`${item.payloadId} is not null and not ${item.incoming}`,
    ));
  }
}

export async function enqueue(mailboxId: string, summaries: Summary[], expectedGeneration?: string, fetchedAt = Date.now()) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(mailbox).where(eq(mailbox.mailboxId, mailboxId)).for("update");
    if (!row?.generation || (expectedGeneration && row.generation !== expectedGeneration)) return;
    const versions = await tx.select({ version: view.version }).from(view).where(eq(view.mailboxId, mailboxId));
    await queueSummaries(tx, mailboxId, versions, summaries, true, fetchedAt);
  });
}

export async function runBackfillOnce(
  tokenFor: typeof offlineProviderToken = offlineProviderToken,
  list: typeof listMessages = listMessages,
) {
  const lease = crypto.randomUUID();
  const claimed = await db.transaction(async (tx) => {
    const [next] = await tx.select({ job: backfill, row: account, generation: mailbox.generation })
      .from(backfill).innerJoin(mailbox, eq(mailbox.mailboxId, backfill.mailboxId))
      .innerJoin(account, eq(account.id, backfill.mailboxId))
      .where(sql`not ${backfill.done} and ${backfill.availableAt} <= now() and ${mailbox.generation} is not null`)
      .orderBy(backfill.availableAt).limit(1).for("update", { of: backfill, skipLocked: true });
    if (next) await tx.update(backfill).set({ lease, availableAt: sql`now() + interval '5 minutes'` })
      .where(and(eq(backfill.mailboxId, next.job.mailboxId), eq(backfill.version, next.job.version)));
    return next;
  });
  if (!claimed) return false;
  const { job, row, generation } = claimed;
  const owned = and(eq(backfill.mailboxId, job.mailboxId), eq(backfill.version, job.version), eq(backfill.lease, lease));
  try {
    const provider = asMailbox(row);
    if (!provider) throw new MailError(404, "Mailbox not found.");
    const fetchedAt = Date.now();
    const page = await list(provider, await tokenFor(provider), Math.min(provider.providerId === "google" ? 4 : 50, 200 - job.discovered), job.cursor ?? undefined);
    const found = page.messages.slice(0, 200 - job.discovered);
    const finished = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(mailbox).where(eq(mailbox.mailboxId, job.mailboxId)).for("update");
      if (!current?.generation || current.generation !== generation) return;
      const discovered = job.discovered + found.length;
      const cursor = page.nextCursor;
      const done = discovered >= 200 || !cursor || cursor === job.cursor;
      const [saved] = await tx.update(backfill).set({ cursor, discovered, done, lease: null, error: null, availableAt: sql`now()` }).where(owned).returning();
      if (saved) await queueSummaries(tx, job.mailboxId, [job], found, false, fetchedAt);
      return Boolean(saved && done && job.version === 1);
    });
    await enqueueMailEmbeddings(job.mailboxId, found, false);
    if (finished && generation) {
      captureCloudEvent(row.userId, { name: "categorization_setup_finished", properties: { outcome: "success" } },
        generation, new Date(fetchedAt));
    }
  } catch (error) {
    diagnostic("categorization.backfill_failed", { account: accountReference(job.mailboxId), view: job.version, discovered: job.discovered, ...diagnosticError(error) });
    await db.update(backfill).set({
      lease: null, error: error instanceof MailError && [401, 403].includes(error.status) ? "reconnect" : "retrying",
      availableAt: new Date(Date.now() + Math.max(15 * 60_000, error instanceof MailError ? error.retryAfterMs ?? 0 : 0)),
    }).where(owned);
  }
  return true;
}

async function writeManualCategory(
  mailboxId: string, messageId: string, selection: { id: Category; version: number } | { name: string },
) {
  return db.transaction(async (tx) => {
    await lockMailbox(tx, mailboxId);
    const [row] = await tx.select().from(view).where(and(eq(view.mailboxId, mailboxId), "version" in selection ? eq(view.version, selection.version) : undefined))
      .orderBy(desc(view.version)).limit(1);
    if (!row) return "conflict" as const;
    const categories = taxonomyFromMailbox(row).categories;
    const matches = categories.filter((entry) =>
      "name" in selection ? entry.name === selection.name : entry.id === selection.id,
    );
    if (matches.length !== 1) return "invalid" as const;
    const category = matches[0]!.id;
    await tx.insert(override).values({ mailboxId, messageId, category, version: row.version })
      .onConflictDoUpdate({ target: [override.mailboxId, override.messageId, override.version], set: { category } });
    // Cancel pending and in-flight work for the active taxonomy.
    const removed = await tx.delete(item)
      .where(and(eq(item.mailboxId, mailboxId), eq(item.messageId, messageId), eq(item.version, row.version))).returning({ id: item.payloadId });
    await removePayloads(removed.map(({ id }) => id));
    return "saved" as const;
  });
}

export function setManualCategory(mailboxId: string, messageId: string, category: Category, expectedVersion: number) {
  return writeManualCategory(mailboxId, messageId, { id: category, version: expectedVersion });
}

export async function categorizeMessageByName(mailboxId: string, messageId: string, name: string): Promise<undefined> {
  if (!validId(messageId)) throw new MailError(400, "Invalid message ID.");
  const result = await writeManualCategory(mailboxId, messageId, { name });
  if (result === "conflict") throw new MailError(409, "Taxonomy version conflict.");
  if (result === "invalid") throw new MailError(400, "Provide a unique category name.");
}

function taxonomyFromMailbox(box: Pick<typeof view.$inferSelect, "version" | "prompt" | "categories">) {
  return { version: box.version, prompt: box.prompt, categories: [...(box.categories ?? defaultCategories).map((category) => ({ ...category, name: titleCaseCategory(category.name) })), fallbackCategory] };
}

export async function categorySnapshot(mailboxId: string, ids: string[], version?: number) {
  return db.transaction(async (tx) => {
    await lockMailbox(tx, mailboxId);
    const [box] = await tx.select().from(view).where(and(eq(view.mailboxId, mailboxId), version === undefined ? undefined : eq(view.version, version)))
      .orderBy(desc(view.version)).limit(1);
    if (!box) throw Object.assign(new Error("Unknown category view"), { code: "UNKNOWN_CATEGORY_VIEW" });
    const results = new Map<string, Category>();
    if (ids.length) {
      const rows = await tx.select({ id: item.messageId, category: item.category }).from(item)
        .where(and(eq(item.mailboxId, mailboxId), eq(item.version, box.version), inArray(item.messageId, ids)));
      const manual = await tx.select({ id: override.messageId, category: override.category }).from(override)
        .where(and(eq(override.mailboxId, mailboxId), eq(override.version, box.version), inArray(override.messageId, ids)));
      for (const row of rows) if (row.category !== null) results.set(row.id, row.category);
      for (const row of manual) results.set(row.id, row.category);
    }
    return { taxonomy: taxonomyFromMailbox(box), results };
  });
}

export async function categoryViews(mailboxId: string) {
  return db.transaction(async (tx) => {
    const box = await lockMailbox(tx, mailboxId);
    let rows = await tx.select().from(view).where(eq(view.mailboxId, mailboxId)).orderBy(view.version);
    if (!rows.some((row) => row.prompt === actionViewPrompt) && box.version < 2147483647) {
      const version = box.version + 1;
      await tx.insert(view).values({ mailboxId, version, name: "Action", prompt: actionViewPrompt, categories: actionCategories });
      await tx.update(mailbox).set({ version, revision: crypto.randomUUID() }).where(eq(mailbox.mailboxId, mailboxId));
      if (box.generation) await scheduleBackfills(tx, mailboxId, [{ version }]);
      rows = await tx.select().from(view).where(eq(view.mailboxId, mailboxId)).orderBy(view.version);
    }
    return rows.map((row) => ({ ...taxonomyFromMailbox(row), name: row.name, builtin: row.version === 1 || row.prompt === actionViewPrompt }));
  });
}

export async function categoryResults(mailboxId: string, ids: string[]) {
  return (await categorySnapshot(mailboxId, ids)).results;
}

export async function deleteCategoryView(mailboxId: string, version: number) {
  if (version <= 1) return false;
  return db.transaction(async (tx) => {
    await lockMailbox(tx, mailboxId);
    const [selected] = await tx.select().from(view).where(and(eq(view.mailboxId, mailboxId), eq(view.version, version)));
    if (selected?.prompt === actionViewPrompt) return false;
    const [deleted] = await tx.delete(view).where(and(eq(view.mailboxId, mailboxId), eq(view.version, version))).returning();
    if (!deleted) return false;
    const removed = await tx.delete(item).where(and(eq(item.mailboxId, mailboxId), eq(item.version, version))).returning({ id: item.payloadId });
    await removePayloads(removed.map(({ id }) => id));
    await tx.delete(override).where(and(eq(override.mailboxId, mailboxId), eq(override.version, version)));
    await tx.update(mailbox).set({
      revision: crypto.randomUUID(),
      prompt: sql`case when ${mailbox.version} = ${version} then null else ${mailbox.prompt} end`,
      categories: sql`case when ${mailbox.version} = ${version} then null else ${mailbox.categories} end`,
    }).where(eq(mailbox.mailboxId, mailboxId));
    return true;
  });
}

export async function categorizationApplySnapshot(mailboxId: string) {
  return db.transaction(async (tx) => {
    const row = await lockMailbox(tx, mailboxId);
    return { version: row.version, revision: row.revision };
  });
}

export async function categorizationStatus(mailboxId: string) {
  return db.transaction(async (tx) => {
    const box = await lockMailbox(tx, mailboxId);
    const [active] = await tx.select().from(view).where(eq(view.mailboxId, mailboxId)).orderBy(desc(view.version)).limit(1);
    const [counts] = await tx.select({
      completed: sql<number>`count(*) filter (where ${item.category} is not null)::int`,
      pending: sql<number>`count(*) filter (where ${item.payloadId} is not null and ${item.expiresAt} > now())::int`,
      failed: sql<number>`count(*) filter (where ${item.category} is null and (${item.payloadId} is null or ${item.expiresAt} <= now()))::int`,
    }).from(item).where(and(eq(item.mailboxId, mailboxId), eq(item.version, active!.version)));
    const [manual] = await tx.select({ count: sql<number>`count(*)::int` }).from(override).where(and(eq(override.mailboxId, mailboxId), eq(override.version, active!.version)));
    const [discovery] = await tx.select({ discovered: backfill.discovered, done: backfill.done, error: backfill.error })
      .from(backfill).where(and(eq(backfill.mailboxId, mailboxId), eq(backfill.version, active!.version)));
    const [syncStatus] = await tx.select({ error: sync.error }).from(sync).where(eq(sync.mailboxId, mailboxId));
    return {
      discovery: discovery ?? null,
      syncError: syncStatus?.error ?? null,
      enabled: !!box.generation, version: box.version, ...counts,
      completed: (counts?.completed ?? 0) + (manual?.count ?? 0),
      taxonomy: taxonomyFromMailbox(active!),
    };
  });
}

export async function applyTaxonomy(mailboxId: string, prompt: string, definitions: CategoryDefinition[], expectedVersion: number, expectedRevision: string, name?: string) {
  return db.transaction(async (tx) => {
    const row = await lockMailbox(tx, mailboxId);
    if (row.version !== expectedVersion || row.revision !== expectedRevision || row.version >= 2147483647) return false;
    const version = row.version + 1;
    const generation = row.generation ?? crypto.randomUUID();
    await tx.update(mailbox).set({ version, prompt, categories: definitions, generation, revision: crypto.randomUUID() }).where(eq(mailbox.mailboxId, mailboxId));
    await tx.insert(view).values({ mailboxId, version, name, prompt, categories: definitions });
    await scheduleBackfills(tx, mailboxId, [{ version }]);
    return true;
  });
}

export async function runCategorizationOnce(model: string, classifySummary: typeof classify = classify, priority = { incomingStreak: 0 }) {
  await db.execute(sql`update categorization_item set payload_id = null, lease = null
    where payload_id is not null and expires_at <= now()`);
  const lease = crypto.randomUUID();
  const [job] = await db.transaction(async (tx) => {
    const [next] = await tx.select().from(item)
      .where(sql`${item.payloadId} is not null and ${item.availableAt} <= now() and ${item.expiresAt} > now()
        and exists (select 1 from ${mailbox} where ${mailbox.mailboxId} = ${item.mailboxId} and ${mailbox.generation} is not null and exists (select 1 from ${view} where ${view.mailboxId} = ${item.mailboxId} and ${view.version} = ${item.version}))`)
      .orderBy(priority.incomingStreak >= 10 ? asc(item.incoming) : desc(item.incoming), item.availableAt).limit(1).for("update", { skipLocked: true });
    if (!next) return [];
    return tx.update(item).set({ lease, availableAt: sql`now() + interval '1 minute'` })
      .where(and(eq(item.mailboxId, next.mailboxId), eq(item.messageId, next.messageId), eq(item.version, next.version)))
      .returning();
  });
  if (!job?.payloadId) return false;
  priority.incomingStreak = job.incoming ? Math.min(10, priority.incomingStreak + 1) : 0;
  const owned = and(eq(item.mailboxId, job.mailboxId), eq(item.messageId, job.messageId), eq(item.version, job.version), eq(item.lease, lease), sql`${item.expiresAt} > now()`);
  const [stillOwned] = await db.select({ generation: mailbox.generation, categories: view.categories, userId: account.userId }).from(item)
    .innerJoin(account, eq(account.id, item.mailboxId))
    .innerJoin(mailbox, eq(mailbox.mailboxId, item.mailboxId))
    .innerJoin(view, and(eq(view.mailboxId, item.mailboxId), eq(view.version, item.version)))
    .where(and(owned, sql`${mailbox.generation} is not null`));
  if (!stillOwned?.generation) return true;
  const finish = async (values: Partial<typeof item.$inferInsert>) => {
    await db.transaction(async (tx) => {
      const [row] = await tx.select({ generation: mailbox.generation, version: mailbox.version }).from(mailbox)
        .where(eq(mailbox.mailboxId, job.mailboxId)).for("update");
      if (row?.generation === stillOwned.generation) await tx.update(item).set(values).where(owned);
    });
  };
  const payload = await readPayload(job.payloadId);
  if (!payload) {
    await finish({ payloadId: null, lease: null });
    return true;
  }
  if (job.expiresAt.getTime() <= Date.now()) return true;
  let category: Category;
  try {
    const definitions = stillOwned.categories ?? defaultCategories;
    category = await classifySummary(payload, model, definitions, stillOwned.userId);
    if (category !== fallbackCategory.id && !definitions.some(({ id }) => id === category)) throw new Error("Invalid category decision");
  } catch (error) {
    if (error instanceof BillingError) {
      diagnostic("categorization.billing_deferred", {
        account: accountReference(job.mailboxId),
        view: job.version,
        ...diagnosticError(error),
      });
      const retryAt = error.resetsAt?.getTime() ?? Date.now() + 300_000;
      await finish({ lease: null, availableAt: new Date(Math.min(retryAt, Date.now() + 300_000)) });
      return true;
    }
    const attempts = job.attempts + 1;
    diagnostic("categorization.classification_failed", { account: accountReference(job.mailboxId), view: job.version, attempts, terminal: attempts >= 3, ...diagnosticError(error) });
    await finish({
      attempts, lease: null, availableAt: new Date(Date.now() + 30_000 * 2 ** (attempts - 1)),
      ...(attempts >= 3 ? { payloadId: null } : {}),
    });
    if (attempts >= 3) await removePayloads([job.payloadId]);
    return true;
  }
  await finish({ category, payloadId: null, lease: null });
  await removePayloads([job.payloadId]);
  return true;
}
