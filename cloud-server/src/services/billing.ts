import { and, eq, sql } from "drizzle-orm";
import { gateway as aiGateway } from "ai";
import { aiBudget, aiCharge, billingAccount } from "../db/app-schema";
import { db } from "../db/client";

export const plans = {
  free: { name: "Free", monthlyPriceCents: 0, aiMicros: 2_000_000, rank: 0 },
  plus: { name: "Plus", monthlyPriceCents: 1000, aiMicros: 5_000_000, rank: 1 },
  pro: { name: "Pro", monthlyPriceCents: 3000, aiMicros: 10_000_000, rank: 2 },
} as const;

export type Plan = keyof typeof plans;
type BillingAccount = typeof billingAccount.$inferSelect;
type Operation = "classification" | "proposal" | "embedding" | "agent";

export class BillingError extends Error {
  constructor(public status: 403 | 429 | 503, message: string, public resetsAt?: Date) {
    super(message);
  }
}

export function effectivePlan(account: BillingAccount | undefined, now: Date): Plan {
  if (account?.paidUntil && account.paidUntil > now && (account.plan === "plus" || account.plan === "pro")) {
    return account.plan;
  }
  return "free";
}

function billingMonth(now: Date) {
  return {
    month: now.toISOString().slice(0, 7),
    resetsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
  };
}

export async function billingStatus(userId: string) {
  const now = new Date();
  const { month, resetsAt } = billingMonth(now);
  const [account] = await db.select().from(billingAccount).where(eq(billingAccount.userId, userId));
  const [budget] = await db.select().from(aiBudget).where(and(eq(aiBudget.userId, userId), eq(aiBudget.month, month)));
  const plan = effectivePlan(account, now);
  return { plan, usedMicros: budget?.usedMicros ?? 0, limitMicros: plans[plan].aiMicros, resetsAt, canManage: !!account?.customerId };
}

/** Call after authenticating the user or resolving the owner from a trusted job. */
export async function requirePlan(userId: string, minimum: Plan) {
  const [account] = await db.select().from(billingAccount).where(eq(billingAccount.userId, userId));
  const plan = effectivePlan(account, new Date());
  if (plans[plan].rank < plans[minimum].rank) {
    throw new BillingError(403, `This feature requires Mailbit ${plans[minimum].name}.`);
  }
  return plan;
}

function maximumCost(operation: Operation) {
  const raw = operation === "classification"
    ? process.env.AI_CLASSIFICATION_MAX_MICROS
    : operation === "proposal" ? process.env.AI_PROPOSAL_MAX_MICROS
    : operation === "agent" ? process.env.AI_AGENT_MAX_MICROS ?? "100000"
    : process.env.AI_EMBEDDING_MAX_MICROS;
  const amount = Number(raw);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > plans.free.aiMicros) {
    throw new BillingError(503, "AI billing is not configured for this operation.");
  }
  return amount;
}

type MeteredResult = {
  providerMetadata?: { gateway?: Record<string, unknown> };
};

/** Reserve before calling the provider, then settle exactly once by reservation ID. */
export async function withAiBilling<T extends MeteredResult>(userId: string, operation: Operation, call: () => Promise<T>): Promise<T> {
  const amount = maximumCost(operation);
  const id = crypto.randomUUID();
  const month = await db.transaction(async (tx) => {
    await tx.insert(billingAccount).values({ userId }).onConflictDoNothing();
    const [account] = await tx.select().from(billingAccount).where(eq(billingAccount.userId, userId)).for("update");
    const now = new Date();
    const { month, resetsAt } = billingMonth(now);
    const limit = plans[effectivePlan(account, now)].aiMicros;
    const budgetKey = and(eq(aiBudget.userId, userId), eq(aiBudget.month, month));
    await tx.insert(aiBudget).values({ userId, month }).onConflictDoNothing();
    const [reserved] = await tx.update(aiBudget).set({ usedMicros: sql`${aiBudget.usedMicros} + ${amount}` })
      .where(and(budgetKey, sql`${aiBudget.usedMicros} <= ${limit - amount}`)).returning();
    if (!reserved) throw new BillingError(429, "Your monthly AI allowance is used up.", resetsAt);
    await tx.insert(aiCharge).values({ id, userId, month, operation, amountMicros: amount });
    return month;
  });

  // A timeout or missing cost may still have incurred spend. Keep the reservation.
  const result = await call();
  const gateway = result.providerMetadata?.gateway;
  const generationId = typeof gateway?.generationId === "string" ? gateway.generationId : null;
  const raw = gateway?.cost ?? (generationId
    ? (await aiGateway.getGenerationInfo({ id: generationId }).catch(() => null))?.totalCost
    : undefined);
  const dollars = typeof raw === "number" || (typeof raw === "string" && /^\d+(?:\.\d+)?$/.test(raw)) ? Number(raw) : NaN;
  const actual = Math.ceil(dollars * 1_000_000);
  if (!Number.isSafeInteger(actual) || actual < 0 || actual > 1_000_000_000) {
    if (generationId) {
      await db.update(aiCharge).set({ generationId }).where(eq(aiCharge.id, id));
    }
    console.warn("AI usage could not be reconciled", { id, operation });
    throw new BillingError(503, "AI usage could not be verified.");
  }
  await db.transaction(async (tx) => {
    const [settled] = await tx.update(aiCharge).set({
      amountMicros: actual,
      settled: true,
      generationId,
    }).where(and(eq(aiCharge.id, id), eq(aiCharge.settled, false))).returning();
    if (settled) {
      await tx.update(aiBudget).set({ usedMicros: sql`${aiBudget.usedMicros} + ${actual - amount}` })
        .where(and(eq(aiBudget.userId, userId), eq(aiBudget.month, month)));
    }
  });
  if (actual > amount) {
    console.error("AI charge exceeded its configured maximum", { id, operation });
    throw new BillingError(503, "AI usage exceeded its configured maximum.");
  }
  return result;
}
