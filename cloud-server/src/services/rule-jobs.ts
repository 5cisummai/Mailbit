import { emailSnapshot } from "@mailbit/capabilities";
import { and, desc, eq, lte, sql } from "drizzle-orm";
import { categorizationMailbox, mailRule, mailRuleRun } from "../db/app-schema";
import { account } from "../db/auth-schema";
import { db } from "../db/client";
import { MailError } from "./mail";
import { ruleConfig, runIncomingEmailRule } from "./rule-runner";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Email = ReturnType<typeof emailSnapshot.parse>;

export async function createRule(mailboxId: string, input: unknown) {
  const config = ruleConfig.parse(input);
  return db.transaction(async (tx) => {
    await tx.insert(categorizationMailbox).values({ mailboxId }).onConflictDoNothing();
    await tx.select({ mailboxId: categorizationMailbox.mailboxId }).from(categorizationMailbox)
      .where(eq(categorizationMailbox.mailboxId, mailboxId)).for("update");
    const rules = await tx.select({ id: mailRule.id }).from(mailRule)
      .where(and(eq(mailRule.mailboxId, mailboxId), eq(mailRule.enabled, true))).limit(20);
    if (rules.length >= 20) throw new MailError(400, "Disable a rule before adding another.");
    const [rule] = await tx.insert(mailRule).values({ id: crypto.randomUUID(), mailboxId, config }).returning();
    return rule!;
  });
}

export function listRules(mailboxId: string) {
  return db.select().from(mailRule).where(eq(mailRule.mailboxId, mailboxId)).orderBy(mailRule.createdAt);
}

export async function listRuleRuns(mailboxId: string, ruleId: string) {
  const [rule] = await db.select({ id: mailRule.id }).from(mailRule)
    .where(and(eq(mailRule.mailboxId, mailboxId), eq(mailRule.id, ruleId)));
  if (!rule) throw new MailError(404, "Rule not found.");
  return db.select({
    messageId: mailRuleRun.messageId, status: mailRuleRun.status,
    result: mailRuleRun.result, createdAt: mailRuleRun.createdAt, startedAt: mailRuleRun.startedAt,
  }).from(mailRuleRun).where(eq(mailRuleRun.ruleId, rule.id))
    .orderBy(desc(mailRuleRun.createdAt), desc(mailRuleRun.messageId)).limit(50);
}

export async function disableRule(mailboxId: string, ruleId: string) {
  const [disabled] = await db.update(mailRule).set({ enabled: false })
    .where(and(eq(mailRule.mailboxId, mailboxId), eq(mailRule.id, ruleId))).returning({ id: mailRule.id });
  if (!disabled) throw new MailError(404, "Rule not found.");
}

export async function enqueueIncomingRuleRuns(tx: Transaction, mailboxId: string, messages: Email[], observedAt: Date) {
  if (!messages.length) return;
  const rules = await tx.select({ id: mailRule.id }).from(mailRule)
    .where(and(eq(mailRule.mailboxId, mailboxId), eq(mailRule.enabled, true), lte(mailRule.createdAt, observedAt)));
  if (!rules.length) return;
  await tx.insert(mailRuleRun).values(rules.flatMap(({ id }) =>
    messages.map((email) => ({ ruleId: id, messageId: email.id, email })),
  )).onConflictDoNothing();
}

export async function runRuleJobOnce() {
  const job = await db.transaction(async (tx) => {
    const [next] = await tx.select({ run: mailRuleRun, rule: mailRule, userId: account.userId })
      .from(mailRuleRun).innerJoin(mailRule, eq(mailRule.id, mailRuleRun.ruleId))
      .innerJoin(account, eq(account.id, mailRule.mailboxId))
      .where(eq(mailRuleRun.status, "pending")).orderBy(mailRuleRun.createdAt)
      .limit(1).for("update", { of: mailRuleRun, skipLocked: true });
    if (next) {
      await tx.update(mailRuleRun).set({ status: "running", startedAt: new Date() })
        .where(and(eq(mailRuleRun.ruleId, next.run.ruleId), eq(mailRuleRun.messageId, next.run.messageId)));
    }
    return next;
  });
  if (!job) return false;
  const { rule, run, userId } = job;
  const active = async () => {
    const [row] = await db.select({ enabled: mailRule.enabled }).from(mailRule)
      .where(and(eq(mailRule.id, rule.id), eq(mailRule.mailboxId, rule.mailboxId)));
    return row?.enabled === true;
  };
  const result = await (async () => {
    try {
      if (!await active()) return { status: "stopped", reason: "inactive", completed: [] };
      const config = ruleConfig.parse(rule.config);
      const grants = new Set<string>(["email.read.metadata", ...config.actions.map(({ kind }) => kind)]);
      return await runIncomingEmailRule({
        userId, mailboxId: rule.mailboxId, config, isActive: active,
        hasGrant: (grant) => grants.has(grant) && active(),
      }, {
        type: "email.received", userId, mailboxId: rule.mailboxId, email: emailSnapshot.parse(run.email),
      });
    } catch {
      return { status: "failed", reason: "invalid-or-unavailable" };
    }
  })();
  await db.update(mailRuleRun).set({ status: result.status, result, email: {} })
    .where(and(eq(mailRuleRun.ruleId, run.ruleId), eq(mailRuleRun.messageId, run.messageId)));
  return true;
}

// A provider write may have succeeded before a crash. Never replay it automatically.
export async function markInterruptedRuleRuns() {
  await db.update(mailRuleRun).set({
    status: "interrupted", result: { status: "interrupted", reason: "outcome-unknown" }, email: {},
  }).where(and(eq(mailRuleRun.status, "running"), sql`${mailRuleRun.startedAt} < now() - interval '15 minutes'`));
}
