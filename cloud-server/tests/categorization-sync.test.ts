import { createRule, disableRule, runRuleJobOnce } from "../src/services/rule-jobs";
import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import app from "../src/app";
import { account, user } from "../src/db/auth-schema";
import { categorizationItem, categorizationSync, mailRuleRun } from "../src/db/app-schema";
import { db } from "../src/db/client";
import { beginCategorization, runCategorizationOnce, stopCategorization } from "../src/services/categorization-jobs";
import { runIncomingSyncOnce } from "../src/services/categorization-sync";
import { MailError, offlineProviderToken } from "../src/services/mail";

for (const provider of ["google", "microsoft"] as const) {
  test(`${provider} validates push and categorizes incoming mail without an app session`, async () => {
    const id = crypto.randomUUID();
    const email = `${id}@example.test`;
    const secret = "categorization-test-secret-for-webhooks";
    const serviceAccount = "pubsub@example.test";
    const audience = "https://unit-test.example.test/webhooks/categorization/gmail";
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const key = { ...await exportJWK(publicKey), kid: "test-key", alg: "RS256", use: "sig" };
    const validToken = await new SignJWT({ email: serviceAccount, email_verified: true })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" }).setIssuer("https://accounts.google.com")
      .setAudience(audience).setExpirationTime("5m").sign(privateKey);
    const environment = {
      CATEGORIZATION_INCOMING_SYNC: "true",
      CATEGORIZATION_GMAIL_TOPIC: "projects/test/topics/gmail",
      CATEGORIZATION_GMAIL_PUSH_AUDIENCE: audience,
      CATEGORIZATION_GMAIL_PUSH_SERVICE_ACCOUNT: serviceAccount,
      CATEGORIZATION_WEBHOOK_ORIGIN: "https://unit-test.example.test",
      CATEGORIZATION_WEBHOOK_SECRET: secret,
    };
    const oldEnvironment = Object.fromEntries(Object.keys(environment).map((name) => [name, process.env[name]]));
    Object.assign(process.env, environment);
    const realFetch = globalThis.fetch;
    let changes: "none" | "arrived" | "missed" | "expired" | "throttled" = "none";
    let providerWrites = 0;
    let tokenRefreshes = 0;
    const ruleWrites: unknown[] = [];
    const delta = "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta";
    globalThis.fetch = (async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (url.hostname === "www.googleapis.com") return Response.json({ keys: [key] });
      if (url.hostname === "oauth2.googleapis.com" || url.hostname === "login.microsoftonline.com") {
        tokenRefreshes++;
        const body = input instanceof Request ? await input.text() : String(init?.body);
        expect(new URLSearchParams(body).get("refresh_token")).toBe("offline");
        return Response.json({ access_token: "background", token_type: "Bearer", expires_in: 3600, refresh_token: "rotated" });
      }
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer background");
      if (url.pathname.endsWith("/profile")) return Response.json({ emailAddress: email });
      if (url.pathname.endsWith("/watch")) {
        providerWrites++;
        return Response.json({ historyId: changes === "expired" ? "3" : "1", expiration: String(Date.now() + 3 * 86_400_000) });
      }
      if (url.pathname.endsWith("/subscriptions")) {
        providerWrites++;
        return Response.json({ id, expirationDateTime: new Date(Date.now() + 3 * 86_400_000).toISOString() });
      }
      if (init?.method !== "GET" && url.pathname.includes("/messages/")) {
        ruleWrites.push(JSON.parse(String(init?.body)));
        return Response.json({});
      }
      expect(init?.method).toBe("GET");
      const arrivingId = changes === "missed" ? "missed" : "new";
      if (url.pathname.endsWith("/history")) {
        if (changes === "expired") return new Response(null, { status: 404 });
        if (changes === "throttled") return new Response(null, { status: 429, headers: { "retry-after": "1800" } });
        if (changes === "none") return Response.json({ historyId: "2", history: [] });
        return Response.json({ historyId: "2", history: [{ messagesAdded: [{ message: { id: arrivingId } }] }] });
      }
      if (/\/messages\/(new|missed)$/.test(url.pathname)) return Response.json({ id: arrivingId, snippet: "A new message", payload: { headers: [{ name: "Subject", value: "A new message" }] } });
      if (url.pathname.endsWith("/delta")) {
        if (changes === "expired" && url.searchParams.has("$deltatoken")) return new Response(null, { status: 410 });
        if (changes === "throttled") return new Response(null, { status: 429, headers: { "retry-after": "1800" } });
        return Response.json({
          value: changes === "arrived" || changes === "missed" ? [{ id: arrivingId, subject: "A new message" }] : url.searchParams.has("$deltatoken") ? [] : [{ id: "old" }],
          "@odata.deltaLink": delta + "?$deltatoken=" + (changes === "arrived" || changes === "missed" ? "2" : "1"),
        });
      }
      throw new Error("Unexpected categorization provider request");
    }) as typeof fetch;
    try {
      await db.insert(user).values({ id, name: "Sync test", email });
      await db.insert(account).values({
        id, userId: id, accountId: id, providerId: provider, accessToken: "expired",
        refreshToken: "offline", accessTokenExpiresAt: new Date(0),
        scope: provider === "google" ? "https://www.googleapis.com/auth/gmail.modify" : "Mail.ReadWrite",
      });
      const [row] = await db.select().from(account).where(eq(account.id, id));
      await expect(offlineProviderToken({ ...row!, providerId: provider })).resolves.toBe("background");
      const rule = await createRule(id, {
        version: 1, trigger: "email.received",
        conditions: [{ kind: "subjectContains", value: "new message" }],
        actions: [{ kind: "email.categorize", category: "Primary" }, { kind: "email.markRead" }, { kind: "email.archive" }],
      });
      await beginCategorization(id);
      const run = () => runIncomingSyncOnce();
      const state = async () => (await db.select().from(categorizationSync).where(eq(categorizationSync.mailboxId, id)))[0]!;
      const items = () => db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, id));
      expect(await run()).toBe(true);
      expect((await state()).checkpoint).toContain("1");
      expect(await items()).toEqual([]);
      const push = (valid: boolean) => provider === "google"
        ? app.request("/webhooks/categorization/gmail", {
            method: "POST",
            headers: { authorization: `Bearer ${valid ? validToken : "invalid"}` },
            body: JSON.stringify({ message: { data: Buffer.from(JSON.stringify({ emailAddress: email })).toString("base64url") } }),
          })
        : app.request("/webhooks/categorization/outlook", {
            method: "POST",
            body: JSON.stringify({ value: [{
              subscriptionId: id,
              clientState: valid ? createHmac("sha256", secret).update(id).digest("hex") : "invalid",
            }] }),
          });
      const badPush = await push(false);
      expect(badPush.status).toBe(provider === "google" ? 401 : 202);
      expect((await state()).requested).toBe(false);
      changes = "arrived";
      for (let count = 0; count < 2; count++) {
        expect((await push(true)).status).toBe(provider === "google" ? 204 : 202);
        expect((await state()).requested).toBe(true);
        expect(await run()).toBe(true);
      }
      expect(await items()).toMatchObject([{ messageId: "new", incoming: true, category: null }]);
      expect(await runCategorizationOnce("test", async () => "primary")).toBe(true);
      expect(await items()).toMatchObject([{ messageId: "new", payloadId: null, category: "primary" }]);
      const ruleRuns = () => db.select().from(mailRuleRun).where(eq(mailRuleRun.ruleId, rule.id));
      expect(await ruleRuns()).toMatchObject([{ messageId: "new", status: "pending" }]);
      const claimed = await Promise.all([runRuleJobOnce(), runRuleJobOnce()]);
      expect(claimed.sort()).toEqual([false, true]);
      expect(await ruleRuns()).toMatchObject([{ status: "completed", result: {
        completed: ["email.categorize", "email.markRead", "email.archive"],
      } }]);
      expect(ruleWrites).toEqual(provider === "google"
        ? [{ removeLabelIds: ["UNREAD"] }, { removeLabelIds: ["INBOX"] }]
        : [{ isRead: true }, { destinationId: "archive" }]);
      expect(providerWrites).toBe(1);
      expect(tokenRefreshes).toBe(1);
      // Force a scheduled reconciliation without delivering a notification.
      changes = "missed";
      await db.update(categorizationSync).set({ availableAt: new Date(0) }).where(eq(categorizationSync.mailboxId, id));
      expect(await run()).toBe(true);
      expect((await items()).map(({ messageId }) => messageId).sort()).toEqual(["missed"]);
      changes = "throttled";
      await push(true);
      await run();
      expect((await state()).availableAt.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);
      expect((await state()).checkpoint).toContain("2");
      changes = "expired";
      await db.update(categorizationSync).set({ availableAt: new Date(0) }).where(eq(categorizationSync.mailboxId, id));
      await run();
      expect((await state()).checkpoint).toBeNull();
      await run();
      expect((await state()).checkpoint).not.toBeNull();
      expect((await items()).map(({ messageId }) => messageId).sort()).toEqual(["missed"]);
      await push(true);
      await runIncomingSyncOnce(async () => { throw new MailError(401, "Reconnect"); });
      expect((await state()).error).toBe("reconnect");
      await stopCategorization(id);
      const secondRule = await createRule(id, rule.config);
      const secondRuns = () => db.select().from(mailRuleRun).where(eq(mailRuleRun.ruleId, secondRule.id));
      changes = "none";
      await db.update(categorizationSync).set({ availableAt: new Date(0) }).where(eq(categorizationSync.mailboxId, id));
      expect(await run()).toBe(true);
      changes = "missed";
      await push(true);
      expect(await run()).toBe(true);
      expect(await secondRuns()).toMatchObject([{ messageId: "missed", status: "pending" }]);
      await disableRule(id, rule.id);
      await disableRule(id, secondRule.id);
      while (await runRuleJobOnce()) {
        // Drain claims to confirm disabling prevents pending effects.
      }
      expect(await secondRuns()).toMatchObject([{ status: "stopped" }]);
      expect(ruleWrites).toHaveLength(2);
    } finally {
      globalThis.fetch = realFetch;
      for (const [name, value] of Object.entries(oldEnvironment)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      await db.delete(user).where(eq(user.id, id));
    }
  });
}
