import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db/client";
import { categorizationItem as item, categorizationMailbox as mailbox, categorizationOverride as override } from "../db/app-schema";
import { boundedSummary, classify, taxonomyVersion, type Category, type Summary } from "./categorization";

// All changes to a mailbox's enabled state and queue are serialized on this row.
async function lockMailbox(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], mailboxId: string) {
  await tx.insert(mailbox).values({ mailboxId }).onConflictDoNothing();
  const [row] = await tx.select().from(mailbox).where(eq(mailbox.mailboxId, mailboxId)).for("update");
  return row!;
}

export async function beginCategorization(mailboxId: string) {
  return db.transaction(async (tx) => {
    const row = await lockMailbox(tx, mailboxId);
    if (row.generation) return null;
    const generation = crypto.randomUUID();
    await tx.update(mailbox).set({ generation }).where(eq(mailbox.mailboxId, mailboxId));
    return generation;
  });
}

export async function isCategorizationGenerationCurrent(mailboxId: string, generation: string) {
  const [row] = await db.select({ generation: mailbox.generation }).from(mailbox)
    .where(and(eq(mailbox.mailboxId, mailboxId), eq(mailbox.generation, generation)));
  return !!row;
}

export async function stopCategorization(mailboxId: string, expectedGeneration?: string) {
  await db.transaction(async (tx) => {
    const row = await lockMailbox(tx, mailboxId);
    if (expectedGeneration && row.generation !== expectedGeneration) return;
    await tx.update(mailbox).set({ generation: null }).where(eq(mailbox.mailboxId, mailboxId));
    // Deleting incomplete rows removes summaries and leases, and permits re-enqueue.
    await tx.delete(item).where(and(eq(item.mailboxId, mailboxId), sql`${item.category} is null`));
  });
}

export async function enqueue(mailboxId: string, summaries: Summary[], expectedGeneration?: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(mailbox).where(eq(mailbox.mailboxId, mailboxId)).for("update");
    if (!row?.generation || (expectedGeneration && row.generation !== expectedGeneration)) return;
    if (!summaries.length) return;
    const overrides = await tx.select({ id: override.messageId }).from(override)
      .where(and(eq(override.mailboxId, mailboxId), inArray(override.messageId, summaries.map((message) => message.id))));
    const overridden = new Set(overrides.map(({ id }) => id));
    const remaining = summaries.filter((message) => !overridden.has(message.id));
    if (remaining.length) await tx.insert(item).values(remaining.map((message) => ({
      mailboxId, messageId: message.id, version: taxonomyVersion, summary: boundedSummary(message),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    }))).onConflictDoNothing();
  });
}

export async function setManualCategory(mailboxId: string, messageId: string, category: Category) {
  await db.transaction(async (tx) => {
    await lockMailbox(tx, mailboxId);
    await tx.insert(override).values({ mailboxId, messageId, category })
      .onConflictDoUpdate({ target: [override.mailboxId, override.messageId], set: { category } });
    // Cancel pending and in-flight work, including rows from older taxonomy versions.
    await tx.delete(item)
      .where(and(eq(item.mailboxId, mailboxId), eq(item.messageId, messageId)));
  });
}

export async function categoryResults(mailboxId: string, ids: string[]) {
  if (!ids.length) return new Map<string, Category>();
  const rows = await db.select({ id: item.messageId, category: item.category }).from(item)
    .where(and(eq(item.mailboxId, mailboxId), eq(item.version, taxonomyVersion), inArray(item.messageId, ids)));
  const manual = await db.select({ id: override.messageId, category: override.category }).from(override)
    .where(and(eq(override.mailboxId, mailboxId), inArray(override.messageId, ids)));
  const results = new Map<string, Category>();
  for (const row of rows) if (row.category !== null) results.set(row.id, row.category);
  for (const row of manual) results.set(row.id, row.category);
  return results;
}

export async function categorizationStatus(mailboxId: string) {
  const [enabled] = await db.select().from(mailbox).where(eq(mailbox.mailboxId, mailboxId));
  const [counts] = await db.select({
    completed: sql<number>`count(*) filter (where ${item.category} is not null)::int`,
    pending: sql<number>`count(*) filter (where ${item.summary} is not null and ${item.expiresAt} > now())::int`,
    failed: sql<number>`count(*) filter (where ${item.category} is null and (${item.summary} is null or ${item.expiresAt} <= now()))::int`,
  }).from(item).where(and(eq(item.mailboxId, mailboxId), eq(item.version, taxonomyVersion)));
  const [manual] = await db.select({ count: sql<number>`count(*)::int` }).from(override).where(eq(override.mailboxId, mailboxId));
  return { enabled: !!enabled?.generation, version: taxonomyVersion, ...counts, completed: (counts?.completed ?? 0) + (manual?.count ?? 0) };
}

export async function runCategorizationOnce(model: string, classifySummary: typeof classify = classify) {
  await db.execute(sql`update categorization_item set summary = null, lease = null
    where summary is not null and expires_at <= now()`);
  const lease = crypto.randomUUID();
  const [job] = await db.transaction(async (tx) => {
    const [next] = await tx.select().from(item)
      .where(sql`${item.summary} is not null and ${item.availableAt} <= now() and ${item.expiresAt} > now()
        and exists (select 1 from ${mailbox} where ${mailbox.mailboxId} = ${item.mailboxId} and ${mailbox.generation} is not null)`)
      .orderBy(item.availableAt).limit(1).for("update", { skipLocked: true });
    if (!next) return [];
    return tx.update(item).set({ lease, availableAt: sql`now() + interval '1 minute'` })
      .where(and(eq(item.mailboxId, next.mailboxId), eq(item.messageId, next.messageId), eq(item.version, next.version)))
      .returning();
  });
  if (!job?.summary) return false;
  const owned = and(eq(item.mailboxId, job.mailboxId), eq(item.messageId, job.messageId), eq(item.version, job.version), eq(item.lease, lease), sql`${item.expiresAt} > now()`);
  const [stillOwned] = await db.select({ messageId: item.messageId }).from(item).where(and(owned,
    sql`exists (select 1 from ${mailbox} where ${mailbox.mailboxId} = ${item.mailboxId} and ${mailbox.generation} is not null)`));
  if (!stillOwned) return true;
  const finish = async (values: Partial<typeof item.$inferInsert>) => {
    await db.transaction(async (tx) => {
      const [row] = await tx.select({ generation: mailbox.generation }).from(mailbox)
        .where(eq(mailbox.mailboxId, job.mailboxId)).for("update");
      if (row?.generation) await tx.update(item).set(values).where(owned);
    });
  };
  let category;
  try {
    category = await classifySummary(job.summary, model);
  } catch {
    const attempts = job.attempts + 1;
    await finish({
      attempts, lease: null, availableAt: new Date(Date.now() + 30_000 * 2 ** (attempts - 1)),
      ...(attempts >= 3 ? { summary: null } : {}),
    });
    return true;
  }
  await finish({ category, summary: null, lease: null });
  return true;
}
