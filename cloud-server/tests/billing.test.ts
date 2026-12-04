import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import Stripe from "stripe";
import app from "../src/app";
import { billingAccount } from "../src/db/app-schema";
import { user } from "../src/db/auth-schema";
import { db } from "../src/db/client";
import { billingStatus, requirePlan, withAiBilling } from "../src/services/billing";

test("AI requests across operations share a budget and reserve before making concurrent calls", async () => {
  const id = crypto.randomUUID();
  await db.insert(user).values({ id, name: "Quota test", email: `${id}@example.test` });
  const oldClassMax = process.env.AI_CLASSIFICATION_MAX_MICROS;
  const oldProposalMax = process.env.AI_PROPOSAL_MAX_MICROS;
  process.env.AI_CLASSIFICATION_MAX_MICROS = "600000";
  process.env.AI_PROPOSAL_MAX_MICROS = "600000";
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<{ providerMetadata: { gateway: { cost: string } } }>();
  try {
    const running = withAiBilling(id, "classification", () => {
      started.resolve();
      return response.promise;
    });
    await started.promise;
    let called = false;
    const proposed = () => withAiBilling(id, "proposal", async () => {
      called = true;
      return { providerMetadata: { gateway: { cost: "0.30" } } };
    });
    await expect(proposed()).rejects.toMatchObject({ status: 429 });
    expect(called).toBe(false);
    response.resolve({ providerMetadata: { gateway: { cost: "0.10" } } });
    await running;
    await proposed();
    expect(await billingStatus(id)).toMatchObject({ plan: "free", usedMicros: 400000, limitMicros: 1000000 });

    await expect(requirePlan(id, "plus")).rejects.toMatchObject({ status: 403 });
    await db.update(billingAccount).set({ plan: "plus", paidUntil: new Date(Date.now() + 60_000) })
      .where(eq(billingAccount.userId, id));
    expect(await requirePlan(id, "plus")).toBe("plus");
    await expect(requirePlan(id, "pro")).rejects.toMatchObject({ status: 403 });
    expect(await billingStatus(id)).toMatchObject({ usedMicros: 400000, limitMicros: 5000000 });

    await expect(withAiBilling(id, "classification", async () => ({ providerMetadata: undefined })))
      .rejects.toMatchObject({ status: 503 });
    expect((await billingStatus(id)).usedMicros).toBe(1000000);
    await db.update(billingAccount).set({ paidUntil: new Date(0) }).where(eq(billingAccount.userId, id));
    await expect(requirePlan(id, "plus")).rejects.toMatchObject({ status: 403 });
  } finally {
    response.resolve({ providerMetadata: { gateway: { cost: "0" } } });
    if (oldClassMax === undefined) delete process.env.AI_CLASSIFICATION_MAX_MICROS;
    else process.env.AI_CLASSIFICATION_MAX_MICROS = oldClassMax;
    if (oldProposalMax === undefined) delete process.env.AI_PROPOSAL_MAX_MICROS;
    else process.env.AI_PROPOSAL_MAX_MICROS = oldProposalMax;
    await db.delete(user).where(eq(user.id, id));
  }
}, 10_000);

test("billing starts at Free, requires a bearer session, and rejects unsigned Stripe events", async () => {
  const id = crypto.randomUUID();
  const email = `${id}@example.test`;
  expect((await app.request("/v1/billing")).status).toBe(401);
  const signup = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:1420" },
    body: JSON.stringify({ email, name: "Billing test", password: "disposable-password" }),
  });
  expect(signup.status).toBe(200);
  const session = await signup.json() as { token: string; user: { id: string } };
  const config = {
    STRIPE_SECRET_KEY: "sk_test_fixture",
    STRIPE_WEBHOOK_SECRET: "whsec_fixture",
    STRIPE_PLUS_PRICE_ID: "price_plus",
    STRIPE_PRO_PRICE_ID: "price_pro",
    BILLING_RETURN_URL: "https://mailbit.example.test/billing",
  };
  const original = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
  try {
    const headers = { Authorization: `Bearer ${session.token}` };
    const result = await app.request("/v1/billing", { headers });
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ plan: "free", usedMicros: 0, limitMicros: 1_000_000 });
    Object.assign(process.env, config);
    const payload = JSON.stringify({ type: "customer.subscription.deleted", data: { object: { customer: "cus_unknown" } } });
    const webhook = (signature?: string) => app.request("/webhooks/stripe", {
      method: "POST", body: payload,
      headers: signature ? { "Stripe-Signature": signature } : {},
    });
    expect((await webhook()).status).toBe(400);
    expect((await webhook("invalid")).status).toBe(400);
    const stripe = new Stripe(config.STRIPE_SECRET_KEY);
    const signature = await stripe.webhooks.generateTestHeaderStringAsync({ payload, secret: config.STRIPE_WEBHOOK_SECRET });
    expect((await webhook(signature)).status).toBe(204);
    expect((await webhook(signature)).status).toBe(204);
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await db.delete(user).where(eq(user.id, session.user.id));
  }
});
