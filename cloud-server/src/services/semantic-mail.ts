import { embedMany } from "ai";
import { and, desc, eq, exists, lte, sql } from "drizzle-orm";
import { convert } from "html-to-text";
import { getEncoding } from "js-tiktoken";
import { mailEmbeddingChunk as chunk, mailEmbeddingJob as job, userSettings as settings } from "../db/app-schema";
import { account } from "../db/auth-schema";
import { db } from "../db/client";
import { diagnostic, diagnosticError } from "../lib/diagnostics";
import { BillingError, withAiBilling } from "./billing";
import { loadMessage, MailError, offlineProviderToken, type Mailbox } from "./mail";
import { asMailbox } from "./mailbox-oauth";

const dimensions = 512;
const model = "openai/text-embedding-3-small";
const bodyChunkTokens = 800;
const maxChunks = 12;
let encoding: ReturnType<typeof getEncoding> | undefined;

export function semanticMailAvailable() {
  return process.env.MAIL_SEMANTIC_SEARCH === "true";
}

export function embeddingInputs(message: { subject: string; sender: string; body?: string; html?: string; preview?: string }) {
  const source = message.body?.trim() || (message.html ? convert(message.html.slice(0, 500_000), {
    wordwrap: false,
    selectors: [
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
      { selector: "blockquote", format: "skip" },
      { selector: "script", format: "skip" },
      { selector: "style", format: "skip" },
    ],
  }) : "") || message.preview || "";
  const cleaned = source.replace(/\r\n?/g, "\n").slice(0, 60_000)
    .split(/\n(?:On [^\n]+ wrote:|[- ]{2,}Original Message[- ]*|--[ \t]*)\s*\n/i, 1)[0]
    .split("\n").filter((line) => !/^\s*>/.test(line)).join("\n").trim();
  const prefix = `Subject: ${message.subject.slice(0, 300)}\nFrom: ${message.sender.slice(0, 256)}`;
  if (!cleaned) return [prefix];

  encoding ??= getEncoding("cl100k_base");
  const encode = (value: string) => encoding!.encode(value, [], []);
  const blocks = cleaned.split(/\n\s*\n/);
  const inputs: string[] = [];
  let pending = "";
  for (const block of blocks) {
    if (inputs.length >= maxChunks) break;
    const tokens = encode(block);
    if (encode(pending ? pending + "\n\n" + block : block).length <= bodyChunkTokens) {
      pending = pending ? pending + "\n\n" + block : block;
      continue;
    }
    if (pending) inputs.push(`${prefix}\n\n${pending}`);
    pending = "";
    for (let start = 0; start < tokens.length && inputs.length < maxChunks; start += bodyChunkTokens) {
      const text = encoding.decode(tokens.slice(start, start + bodyChunkTokens));
      if (start + bodyChunkTokens >= tokens.length) pending = text;
      else inputs.push(`${prefix}\n\n${text}`);
    }
  }
  if (pending && inputs.length < maxChunks) inputs.push(`${prefix}\n\n${pending}`);
  return inputs;
}

async function embed(userId: string, values: string[]) {
  const result = await withAiBilling(userId, "embedding", () => embedMany({
    model,
    values,
    dimensions,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(values.length === 1 ? 8_000 : 20_000),
    providerOptions: {
      gateway: { zeroDataRetention: true, disallowPromptTraining: true, only: ["openai"] },
    },
  }));
  if (result.embeddings.length !== values.length ||
    result.embeddings.some((entry) => entry.length !== dimensions || !entry.every(Number.isFinite))) {
    throw new Error("Unexpected embedding dimensions.");
  }
  return result.embeddings;
}

export async function enqueueMailEmbeddings(mailboxId: string, messages: { id: string }[], incoming: boolean) {
  if (!semanticMailAvailable() || !messages.length) return;
  try {
    await db.transaction(async (tx) => {
      const [owner] = await tx.select({ generation: settings.semanticSearchGeneration })
        .from(settings).innerJoin(account, eq(account.userId, settings.userId))
        .where(eq(account.id, mailboxId)).for("share", { of: settings });
      if (!owner?.generation) return;
      const generation = owner.generation;
      await tx.insert(job).values([...new Set(messages.map(({ id }) => id))]
        .map((messageId) => ({ mailboxId, messageId, generation, incoming }))).onConflictDoNothing();
    });
  } catch (error) {
    diagnostic("semantic_mail.enqueue_failed", diagnosticError(error));
  }
}

export async function runMailEmbeddingOnce() {
  const lease = crypto.randomUUID();
  const claimed = await db.transaction(async (tx) => {
    const [next] = await tx.select({ task: job, owner: account }).from(job)
      .innerJoin(account, eq(account.id, job.mailboxId))
      .innerJoin(settings, and(eq(settings.userId, account.userId), eq(settings.semanticSearchGeneration, job.generation)))
      .where(and(eq(job.finished, false), lte(job.availableAt, sql`now()`)))
      .orderBy(desc(job.incoming), job.availableAt).limit(1).for("update", { of: job, skipLocked: true });
    if (!next) return null;
    await tx.update(job).set({ lease, availableAt: sql`now() + interval '5 minutes'` })
      .where(and(eq(job.mailboxId, next.task.mailboxId), eq(job.messageId, next.task.messageId)));
    return next;
  });
  if (!claimed) return false;
  const { task, owner } = claimed;
  const owned = and(eq(job.mailboxId, task.mailboxId), eq(job.messageId, task.messageId), eq(job.lease, lease));
  try {
    const mailbox = asMailbox(owner);
    if (!mailbox) throw new MailError(404, "Mailbox no longer available.");
    const message = await loadMessage(mailbox, await offlineProviderToken(mailbox), task.messageId, true);
    const [preference] = await db.select().from(settings).where(eq(settings.userId, owner.userId));
    if (preference?.semanticSearchGeneration !== task.generation) return true;
    const vectors = await embed(owner.userId, embeddingInputs(message));
    await db.transaction(async (tx) => {
      const [saved] = await tx.update(job).set({ finished: true, lease: null }).where(owned).returning();
      if (saved) await tx.insert(chunk).values(vectors.map((embedding, position) => ({
        mailboxId: task.mailboxId, messageId: task.messageId, position, embedding,
      })));
    });
  } catch (error) {
    diagnostic("semantic_mail.index_failed", diagnosticError(error));
    const quota = error instanceof BillingError && error.status === 429;
    const attempts = task.attempts + (quota ? 0 : 1);
    await db.update(job).set({
      attempts, lease: null,
      finished: attempts >= 3 || (error instanceof MailError && error.status === 404),
      availableAt: quota && error.resetsAt ? error.resetsAt : new Date(Date.now() + Math.max(
        60_000 * 2 ** attempts, error instanceof MailError ? error.retryAfterMs ?? 0 : 0,
      )),
    }).where(owned);
  }
  return true;
}

export async function semanticMailMatches(row: Mailbox, query: string): Promise<string[]> {
  if (!semanticMailAvailable()) return [];
  try {
    const [preference] = await db.select({ generation: settings.semanticSearchGeneration })
      .from(settings).where(eq(settings.userId, row.userId));
    if (!preference?.generation) return [];
    const [indexed] = await db.select({ messageId: job.messageId }).from(job)
      .where(and(eq(job.mailboxId, row.id), eq(job.generation, preference.generation),
        exists(db.select({ id: chunk.messageId }).from(chunk).where(and(
          eq(chunk.mailboxId, job.mailboxId), eq(chunk.messageId, job.messageId),
        ))))).limit(1);
    if (!indexed) return [];
    const [vector] = await embed(row.userId, [query]);
    const nearest = await db.select({ id: chunk.messageId }).from(chunk)
      .innerJoin(job, and(eq(job.mailboxId, chunk.mailboxId), eq(job.messageId, chunk.messageId)))
      .innerJoin(settings, and(eq(settings.userId, row.userId), eq(settings.semanticSearchGeneration, job.generation)))
      .where(eq(chunk.mailboxId, row.id)).groupBy(chunk.messageId)
      .having(sql`min(${chunk.embedding} <=> ${JSON.stringify(vector)}::halfvec) <= 0.6`)
      .orderBy(sql`min(${chunk.embedding} <=> ${JSON.stringify(vector)}::halfvec)`, chunk.messageId).limit(20);
    return nearest.map(({ id }) => id);
  } catch (error) {
    diagnostic("semantic_mail.query_failed", diagnosticError(error));
    return [];
  }
}
