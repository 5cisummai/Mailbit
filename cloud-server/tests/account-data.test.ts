import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import app from "../src/app";
import { billingAccount, userSettings } from "../src/db/app-schema";
import { account, session, user } from "../src/db/auth-schema";
import { db } from "../src/db/client";

async function createAccount() {
  const email = `account-data-${crypto.randomUUID()}@example.test`;
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:1420" },
    body: JSON.stringify({ email, name: "Account Data Test", password: "temporary-password-123" }),
  });
  expect(response.status).toBe(200);
  const result = await response.json() as { user: { id: string }; token: string };
  return { ...result, email };
}

test("exports private account data and deletes the account only from a recent session", async () => {
  const first = await createAccount();
  const second = await createAccount();
  const id = first.user.id;
  const headers = { Authorization: `Bearer ${first.token}` };
  const mailboxId = crypto.randomUUID();
  try {
    await db.insert(account).values({
      id: mailboxId, userId: id, accountId: mailboxId, providerId: "mailbox-google",
      mailboxEmail: first.email, refreshToken: "sensitive-refresh-token", updatedAt: new Date(),
    });
    await db.insert(userSettings).values([
      { userId: id, appearance: "dark", cloudAnalyticsId: "sensitive-analytics-id" },
      { userId: second.user.id, appearance: "light" },
    ]);
    expect((await app.request("/v1/account/export")).status).toBe(401);
    expect((await app.request("/v1/account", { method: "DELETE" })).status).toBe(401);
    const exported = await app.request("/v1/account/export", { headers });
    expect(exported.status).toBe(200);
    expect(exported.headers.get("Cache-Control")).toBe("no-store");
    const raw = await exported.text();
    expect(JSON.parse(raw)).toMatchObject({
      profile: { email: first.email },
      mailboxes: [{ id: mailboxId, email: first.email }],
      settings: { appearance: "dark" },
    });
    for (const secret of [first.token, second.email, "sensitive-refresh-token", "sensitive-analytics-id", "password"]) {
      expect(raw).not.toContain(secret);
    }
    await db.update(session).set({ createdAt: new Date(Date.now() - 16 * 60_000) }).where(eq(session.userId, id));
    expect((await app.request("/v1/account", { method: "DELETE", headers })).status).toBe(403);
    await db.update(session).set({ createdAt: new Date() }).where(eq(session.userId, id));
    await db.insert(billingAccount).values({ userId: id, customerId: "cus_unreachable" });
    expect((await app.request("/v1/account", { method: "DELETE", headers })).status).toBe(503);
    await db.delete(billingAccount).where(eq(billingAccount.userId, id));
    expect((await app.request("/v1/account", { method: "DELETE", headers })).status).toBe(200);
    expect((await app.request("/v1/account/export", { headers })).status).toBe(401);
    expect(await db.select().from(account).where(eq(account.userId, id))).toEqual([]);
    expect(await db.select().from(userSettings).where(eq(userSettings.userId, id))).toEqual([]);
    expect((await app.request("/v1/account/export", { headers: { Authorization: `Bearer ${second.token}` } })).status).toBe(200);
  } finally {
    await db.delete(user).where(eq(user.id, id));
    await db.delete(user).where(eq(user.id, second.user.id));
  }
});
