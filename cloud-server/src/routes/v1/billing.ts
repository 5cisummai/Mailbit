import { captureCloudEvent } from "../../lib/analytics";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import Stripe from "stripe";
import { billingAccount } from "../../db/app-schema";
import { user as users } from "../../db/auth-schema";
import { db } from "../../db/client";
import { auth } from "../../lib/auth";
import { billingStatus, plans, type Plan } from "../../services/billing";
import type { AppEnv } from "../../types/context";

export const billingRoutes = new Hono<AppEnv>();
export const stripeWebhook = new Hono();

function configuration() {
  const key = process.env.STRIPE_SECRET_KEY;
  const plus = process.env.STRIPE_PLUS_PRICE_ID;
  const pro = process.env.STRIPE_PRO_PRICE_ID;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const rawUrl = process.env.BILLING_RETURN_URL;
  if (!key || !plus || !pro || plus === pro || !webhookSecret || !rawUrl) return null;
  const url = URL.parse(rawUrl);
  if (!url || url.protocol !== "https:") return null;
  return {
    stripe: new Stripe(key, { timeout: 10_000, maxNetworkRetries: 1 }),
    prices: { plus, pro },
    webhookSecret,
    returnUrl: url.href,
  };
}

billingRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  const authorization = c.req.header("Authorization");
  if (!authorization?.startsWith("Bearer ")) return c.json({ message: "Unauthorized." }, 401);
  const session = await auth.api.getSession({ headers: new Headers({ Authorization: authorization }) });
  if (!session) return c.json({ message: "Unauthorized." }, 401);
  c.set("session", session);
  await next();
});
billingRoutes.onError((_error, c) => {
  console.error("Billing request failed");
  return c.json({ message: "Billing is temporarily unavailable." }, 503);
});

billingRoutes.get("/", async (c) => {
  const status = await billingStatus(c.get("session")!.user.id);
  return c.json({ ...status, plans });
});

billingRoutes.post("/checkout", bodyLimit({ maxSize: 4096 }), async (c) => {
  const config = configuration();
  if (!config) return c.json({ message: "Billing is unavailable." }, 503);
  const body = await c.req.json().catch(() => null);
  const plan: unknown = body?.plan;
  if (plan !== "plus" && plan !== "pro") return c.json({ message: "Choose Plus or Pro." }, 400);
  const user = c.get("session")!.user;
  const { stripe, prices, returnUrl } = config;
  const price = await stripe.prices.retrieve(prices[plan]);
  if (!price.active || price.currency !== "usd" || price.unit_amount !== plans[plan].monthlyPriceCents ||
      price.recurring?.interval !== "month" || price.recurring.interval_count !== 1 ||
      price.recurring.usage_type !== "licensed") {
    throw new Error("Invalid Stripe Price configuration");
  }
  const result = await db.transaction(async (tx) => {
    const [owner] = await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for("update");
    if (!owner) return null;
    await tx.insert(billingAccount).values({ userId: user.id }).onConflictDoNothing();
    const [account] = await tx.select().from(billingAccount).where(eq(billingAccount.userId, user.id)).for("update");
    const customer = account.customerId ?? (await stripe.customers.create(
      { metadata: { mailbitUserId: user.id } }, { idempotencyKey: `mailbit-customer-${user.id}` },
    )).id;
    if (!account.customerId) await tx.update(billingAccount).set({ customerId: customer }).where(eq(billingAccount.userId, user.id));
    const subscriptions = await stripe.subscriptions.list({ customer, status: "all", limit: 100 });
    if (subscriptions.has_more || subscriptions.data.some(({ status }) => status !== "canceled" && status !== "incomplete_expired")) {
      return null;
    }
    if (account.checkoutId) {
      const previous = await stripe.checkout.sessions.retrieve(account.checkoutId, { expand: ["line_items"] });
      if (previous.status === "open" && previous.line_items?.data[0]?.price?.id === prices[plan]) return previous.url;
      if (previous.status === "open") await stripe.checkout.sessions.expire(previous.id);
    }
    const checkout = await stripe.checkout.sessions.create({
      customer,
      mode: "subscription",
      line_items: [{ price: prices[plan], quantity: 1 }],
      success_url: returnUrl,
      cancel_url: returnUrl,
      client_reference_id: user.id,
    }, { idempotencyKey: `mailbit-checkout-${customer}-${account.checkoutId ?? "first"}-${plan}` });
    await tx.update(billingAccount).set({ checkoutId: checkout.id }).where(eq(billingAccount.userId, user.id));
    return checkout.url;
  });
  if (!result) return c.json({ message: "Manage your existing subscription in the billing portal." }, 409);
  return c.json({ url: result });
});

billingRoutes.post("/portal", async (c) => {
  const config = configuration();
  if (!config) return c.json({ message: "Billing is unavailable." }, 503);
  const [account] = await db.select().from(billingAccount).where(eq(billingAccount.userId, c.get("session")!.user.id));
  if (!account?.customerId) return c.json({ message: "No billing account." }, 404);
  const portal = await config.stripe.billingPortal.sessions.create({
    customer: account.customerId,
    return_url: config.returnUrl,
  });
  return c.json({ url: portal.url });
});

stripeWebhook.post("/", bodyLimit({ maxSize: 256 * 1024 }), async (c) => {
  const config = configuration();
  if (!config) return c.body(null, 503);
  const signature = c.req.header("Stripe-Signature");
  if (!signature) return c.body(null, 400);
  let event: Stripe.Event;
  try {
    event = await config.stripe.webhooks.constructEventAsync(await c.req.text(), signature, config.webhookSecret);
  } catch {
    return c.body(null, 400);
  }
  if (event.type !== "checkout.session.completed" && event.type !== "invoice.paid" &&
      event.type !== "invoice.payment_failed" && event.type !== "customer.subscription.updated" &&
      event.type !== "customer.subscription.deleted") return c.body(null, 204);
  const customer = event.data.object.customer;
  const customerId = typeof customer === "string" ? customer : customer?.id;
  if (!customerId) return c.body(null, 204);
  try {
    const activation = await db.transaction(async (tx) => {
      const [account] = await tx.select().from(billingAccount).where(eq(billingAccount.customerId, customerId)).for("update");
      if (!account) return;
      // Read current Stripe state so retries and out-of-order events are safe.
      const subscriptions = await config.stripe.subscriptions.list({
        customer: customerId, status: "active", limit: 10, expand: ["data.latest_invoice"],
      });
      let plan: Plan = "free";
      let paidUntil: Date | null = null;
      for (const subscription of subscriptions.data) {
        const invoice = subscription.latest_invoice;
        if (!invoice || typeof invoice === "string" || invoice.status !== "paid") continue;
        for (const item of subscription.items.data) {
          const candidate = item.price.id === config.prices.pro ? "pro" : item.price.id === config.prices.plus ? "plus" : "free";
          if (candidate === "free" || plans[candidate].rank < plans[plan].rank) continue;
          const end = new Date(item.current_period_end * 1000);
          if (candidate !== plan || !paidUntil || end > paidUntil) {
            plan = candidate;
            paidUntil = end;
          }
        }
      }
      await tx.update(billingAccount).set({ plan, paidUntil }).where(eq(billingAccount.userId, account.userId));
      if (account.plan === "free" && plan !== "free") return { userId: account.userId, plan };
    });
    if (activation) {
      captureCloudEvent(activation.userId, { name: "paid_plan_activated", properties: { plan: activation.plan } }, event.id, new Date(event.created * 1000));
    }
  } catch {
    console.error("Stripe subscription sync failed");
    return c.body(null, 503);
  }
  return c.body(null, 204);
});
