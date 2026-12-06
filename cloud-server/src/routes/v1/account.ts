import { eq, inArray, and, gt } from "drizzle-orm";
import { Hono } from "hono";
import Stripe from "stripe";
import { account, session, user } from "../../db/auth-schema";
import { agentConversation, agentTurn, billingAccount, aiBudget, categorizationItem, categorizationOverride, categorizationView, userSettings } from "../../db/app-schema";
import { db } from "../../db/client";
import { auth } from "../../lib/auth";
import { removePayloads } from "../../services/categorization-payloads";
import { isMailboxGrant } from "../../services/mailbox-oauth";
import type { AppEnv } from "../../types/context";
import { publicSettings } from "./settings";

const routes = new Hono<AppEnv>();

routes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  const authorization = c.req.header("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return c.json({ message: "Sign in to continue." }, 401);
  }
  const session = await auth.api.getSession({ headers: new Headers({ Authorization: authorization }) });
  if (!session) return c.json({ message: "Sign in to continue." }, 401);
  c.set("session", session);
  await next();
});

routes.onError((_error, c) => c.json({ message: "Account data is temporarily unavailable. Try again." }, 503));

routes.get("/export", async (c) => {
  const { id, name, email, image, createdAt } = c.get("session")!.user;
  const data = await db.transaction(async (tx) => {
    const [settings] = await tx.select().from(userSettings).where(eq(userSettings.userId, id));
    const connections = await tx.select({
      id: account.id, providerId: account.providerId, mailboxEmail: account.mailboxEmail,
      scope: account.scope, connectedAt: account.createdAt,
    }).from(account).where(eq(account.userId, id));
    const mailboxes = connections.filter(isMailboxGrant).map(({ id, providerId, mailboxEmail, connectedAt }) => ({
      id, provider: providerId.replace(/^mailbox-/, ""), email: mailboxEmail, connectedAt,
    }));
    const ids = mailboxes.map(({ id }) => id);
    const views = await tx.select().from(categorizationView).where(inArray(categorizationView.mailboxId, ids));
    const overrides = await tx.select().from(categorizationOverride).where(inArray(categorizationOverride.mailboxId, ids));
    const classifications = await tx.select({
      mailboxId: categorizationItem.mailboxId, messageId: categorizationItem.messageId,
      version: categorizationItem.version, category: categorizationItem.category,
    }).from(categorizationItem).where(inArray(categorizationItem.mailboxId, ids));
    const [billing] = await tx.select({ plan: billingAccount.plan, paidUntil: billingAccount.paidUntil })
      .from(billingAccount).where(eq(billingAccount.userId, id));
    const aiUsage = await tx.select({ month: aiBudget.month, usedMicros: aiBudget.usedMicros })
      .from(aiBudget).where(eq(aiBudget.userId, id));
    const conversations = await tx.select().from(agentConversation).where(eq(agentConversation.userId, id));
    const turns = await tx.select().from(agentTurn).where(inArray(agentTurn.conversationId, conversations.map(({ id }) => id)))
      .orderBy(agentTurn.createdAt, agentTurn.id);
    return {
      agentConversations: conversations.map((conversation) => ({
        ...conversation, turns: turns.filter(({ conversationId }) => conversationId === conversation.id),
      })),
      settings: { ...publicSettings(settings), cloudAnalytics: settings?.cloudAnalytics ?? null },
      signInMethods: connections.filter(({ providerId }) => !providerId.startsWith("mailbox-")).map(({ providerId }) => providerId),
      mailboxes, categorization: { views, overrides, classifications }, billing: billing ?? null, aiUsage,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
  return c.json({ version: 1, exportedAt: new Date().toISOString(), profile: { id, name, email, image, createdAt }, ...data });
});

routes.delete("/", async (c) => {
  const current = c.get("session")!;
  const id = current.user.id;
  const result = await db.transaction(async (tx) => {
    const [profile] = await tx.select({ id: user.id }).from(user).where(eq(user.id, id)).for("update");
    if (!profile) return { status: "deleted" } as const;
    const [live] = await tx.select({ createdAt: session.createdAt }).from(session).where(and(
      eq(session.id, current.session.id), eq(session.userId, id), gt(session.expiresAt, new Date()),
    )).for("update");
    if (!live || Date.now() - new Date(live.createdAt).getTime() > 15 * 60_000) return { status: "sign-in" } as const;

    const [billing] = await tx.select().from(billingAccount).where(eq(billingAccount.userId, id)).for("update");
    if (billing?.customerId) {
      const key = process.env.STRIPE_SECRET_KEY;
      if (!key) throw new Error("Stripe is unavailable");
      const stripe = new Stripe(key, { timeout: 5_000, maxNetworkRetries: 1 });
      // Close checkout first so it cannot activate a subscription after the check.
      if (billing.checkoutId) {
        const checkout = await stripe.checkout.sessions.retrieve(billing.checkoutId);
        if (checkout.status === "open") await stripe.checkout.sessions.expire(checkout.id);
      }
      const subscriptions = await stripe.subscriptions.list({ customer: billing.customerId, status: "all", limit: 100 });
      if (subscriptions.has_more || subscriptions.data.some(({ status }) => status !== "canceled" && status !== "incomplete_expired")) {
        return { status: "subscription" } as const;
      }
    }
    const payloads = await tx.select({ id: categorizationItem.payloadId }).from(categorizationItem)
      .innerJoin(account, eq(account.id, categorizationItem.mailboxId)).where(eq(account.userId, id));
    await tx.delete(user).where(eq(user.id, id));
    return { status: "deleted", payloads } as const;
  });
  if (result.status === "sign-in") return c.json({ message: "Sign out and sign back in to confirm account deletion." }, 403);
  if (result.status === "subscription") return c.json({ message: "End your subscription in Billing before deleting your account." }, 409);
  await removePayloads(result.payloads?.map(({ id }) => id) ?? []);
  return c.json({ deleted: true });
});

export default routes;
