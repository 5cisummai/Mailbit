import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db/client";
import { categorizationItem as item, categorizationMailbox as mailbox, categorizationOverride as override, categorizationView as view } from "../db/app-schema";
import { actionCategories, boundedSummary, classify, defaultCategories, fallbackCategory, titleCaseCategory, type Category, type CategoryDefinition, type Summary } from "./categorization";

const actionViewPrompt = "builtin:action";

// All changes to a mailbox's enabled state and queue are serialized on this row.
async function lockMailbox(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], mailboxId: string) {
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
    await tx.update(mailbox).set({ generation: null, revision: crypto.randomUUID() }).where(eq(mailbox.mailboxId, mailboxId));
    // Deleting incomplete rows removes summaries and leases, and permits re-enqueue.
    await tx.delete(item).where(and(eq(item.mailboxId, mailboxId), sql`${item.category} is null`));
  });
}

export async function enqueue(mailboxId: string, summaries: Summary[], expectedGeneration?: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(mailbox).where(eq(mailbox.mailboxId, mailboxId)).for("update");
    if (!row?.generation || (expectedGeneration && row.generation !== expectedGeneration)) return;
    if (!summaries.length) return;
    const views = await tx.select({ version: view.version }).from(view).where(eq(view.mailboxId, mailboxId));
    for (const current of views) {
      const overrides = await tx.select({ id: override.messageId }).from(override)
        .where(and(eq(override.mailboxId, mailboxId), eq(override.version, current.version), inArray(override.messageId, summaries.map((message) => message.id))));
      const overridden = new Set(overrides.map(({ id }) => id));
      const remaining = summaries.filter((message) => !overridden.has(message.id));
      if (remaining.length) await tx.insert(item).values(remaining.map((message) => ({
        mailboxId, messageId: message.id, version: current.version, summary: boundedSummary(message),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      }))).onConflictDoNothing();
    }
  });
}

export async function setManualCategory(mailboxId: string, messageId: string, category: Category, expectedVersion: number) {
  return db.transaction(async (tx) => {
    await lockMailbox(tx, mailboxId);
    const [row] = await tx.select().from(view).where(and(eq(view.mailboxId, mailboxId), eq(view.version, expectedVersion)));
    if (!row) return "conflict" as const;
    if (category !== fallbackCategory.id && !(row.categories ?? defaultCategories).some((entry) => entry.id === category)) return "invalid" as const;
    await tx.insert(override).values({ mailboxId, messageId, category, version: row.version })
      .onConflictDoUpdate({ target: [override.mailboxId, override.messageId, override.version], set: { category } });
    // Cancel pending and in-flight work for the active taxonomy.
    await tx.delete(item)
      .where(and(eq(item.mailboxId, mailboxId), eq(item.messageId, messageId), eq(item.version, row.version)));
    return "saved" as const;
  });
}

function taxonomyFromMailbox(box: Pick<typeof view.$inferSelect, "version" | "prompt" | "categories">) {
  return { version: box.version, prompt: box.prompt, categories: [...(box.categories ?? defaultCategories).map((category) => ({ ...category, name: titleCaseCategory(category.name) })), fallbackCategory] };
}

export async function categorySnapshot(mailboxId: string, ids: string[], version?: number) {
  return db.transaction(async (tx) => {
    await lockMailbox(tx, mailboxId);
    const [box] = await tx.select().from(view).where(and(eq(view.mailboxId, mailboxId), version === undefined ? undefined : eq(view.version, version)))
      .orderBy(desc(view.version)).limit(1);
    if (!box) throw new Error("Unknown category view");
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
    await tx.delete(item).where(and(eq(item.mailboxId, mailboxId), eq(item.version, version)));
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
      pending: sql<number>`count(*) filter (where ${item.summary} is not null and ${item.expiresAt} > now())::int`,
      failed: sql<number>`count(*) filter (where ${item.category} is null and (${item.summary} is null or ${item.expiresAt} <= now()))::int`,
    }).from(item).where(and(eq(item.mailboxId, mailboxId), eq(item.version, active!.version)));
    const [manual] = await tx.select({ count: sql<number>`count(*)::int` }).from(override).where(and(eq(override.mailboxId, mailboxId), eq(override.version, active!.version)));
    return {
      enabled: !!box.generation, version: box.version, ...counts,
      completed: (counts?.completed ?? 0) + (manual?.count ?? 0),
      taxonomy: taxonomyFromMailbox(active!),
    };
  });
}

export async function applyTaxonomy(mailboxId: string, prompt: string, definitions: CategoryDefinition[], expectedVersion: number, expectedRevision: string, summaries: Summary[], name?: string) {
  return db.transaction(async (tx) => {
    const row = await lockMailbox(tx, mailboxId);
    if (row.version !== expectedVersion || row.revision !== expectedRevision || row.version >= 2147483647) return false;
    const version = row.version + 1;
    const generation = row.generation ?? crypto.randomUUID();
    await tx.update(mailbox).set({ version, prompt, categories: definitions, generation, revision: crypto.randomUUID() }).where(eq(mailbox.mailboxId, mailboxId));
    await tx.insert(view).values({ mailboxId, version, name, prompt, categories: definitions });
    const unique = [...new Map(summaries.slice(0, 200).map((summary) => [summary.id, summary])).values()];
    if (unique.length) await tx.insert(item).values(unique.map((summary) => ({
      mailboxId, messageId: summary.id, version, summary: boundedSummary(summary),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    }))).onConflictDoNothing();
    return true;
  });
}

export async function runCategorizationOnce(model: string, classifySummary: typeof classify = classify) {
  await db.execute(sql`update categorization_item set summary = null, lease = null
    where summary is not null and expires_at <= now()`);
  const lease = crypto.randomUUID();
  const [job] = await db.transaction(async (tx) => {
    const [next] = await tx.select().from(item)
      .where(sql`${item.summary} is not null and ${item.availableAt} <= now() and ${item.expiresAt} > now()
        and exists (select 1 from ${mailbox} where ${mailbox.mailboxId} = ${item.mailboxId} and ${mailbox.generation} is not null and exists (select 1 from ${view} where ${view.mailboxId} = ${item.mailboxId} and ${view.version} = ${item.version}))`)
      .orderBy(item.availableAt).limit(1).for("update", { skipLocked: true });
    if (!next) return [];
    return tx.update(item).set({ lease, availableAt: sql`now() + interval '1 minute'` })
      .where(and(eq(item.mailboxId, next.mailboxId), eq(item.messageId, next.messageId), eq(item.version, next.version)))
      .returning();
  });
  if (!job?.summary) return false;
  const owned = and(eq(item.mailboxId, job.mailboxId), eq(item.messageId, job.messageId), eq(item.version, job.version), eq(item.lease, lease), sql`${item.expiresAt} > now()`);
  const [stillOwned] = await db.select({ generation: mailbox.generation, categories: view.categories }).from(item)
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
  let category: Category;
  try {
    category = await classifySummary(job.summary, model, stillOwned.categories ?? defaultCategories);
    if (category !== fallbackCategory.id && !(stillOwned.categories ?? defaultCategories).some((entry) => entry.id === category)) throw new Error("Invalid category");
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
