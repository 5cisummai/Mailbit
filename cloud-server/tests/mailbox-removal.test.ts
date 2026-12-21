import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import app from "../src/app";
import { categorizationItem, categorizationMailbox, mailRule } from "../src/db/app-schema";
import { account, user } from "../src/db/auth-schema";
import { db } from "../src/db/client";
import { readPayload, removePayloads, savePayload } from "../src/services/categorization-payloads";
import { createTestSession } from "./session";

test("mailbox removal checks ownership, clears mailbox data and preserves the sign-in identity", async () => {
  const owner = await createTestSession({ name: "Mailbox Owner" });
  const other = await createTestSession({ name: "Other User" });
  const legacyId = crypto.randomUUID();
  const separateId = crypto.randomUUID();
  const subject = crypto.randomUUID();
  const payloadId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 60_000);
  const headers = { Authorization: `Bearer ${owner.token}` };
  const remove = (id: string, headers?: HeadersInit) =>
    app.request(`/v1/mailboxes/${id}`, { method: "DELETE", headers });

  try {
    await db.insert(account).values([
      { id: legacyId, userId: owner.user.id, accountId: subject, providerId: "google", mailboxEmail: "legacy@example.test", accessToken: "legacy-token", refreshToken: "legacy-refresh" },
      { id: separateId, userId: owner.user.id, accountId: crypto.randomUUID(), providerId: "mailbox-microsoft", mailboxEmail: "separate@example.test" },
    ]);
    await db.insert(categorizationMailbox).values([{ mailboxId: legacyId }, { mailboxId: separateId }]);
    await db.insert(categorizationItem).values({ mailboxId: legacyId, messageId: "message", version: 1, payloadId, expiresAt });
    await savePayload(payloadId, { sender: "sender", subject: "subject", preview: "preview" }, expiresAt);
    await db.insert(mailRule).values({ id: crypto.randomUUID(), mailboxId: legacyId, config: {} });

    expect((await remove(separateId)).status).toBe(401);
    expect((await remove(separateId, { Authorization: `Bearer ${other.token}` })).status).toBe(404);
    expect((await remove(separateId, headers)).status).toBe(200);
    expect(await db.select().from(account).where(eq(account.id, separateId))).toEqual([]);
    expect(await db.select().from(categorizationMailbox).where(eq(categorizationMailbox.mailboxId, separateId))).toEqual([]);

    expect((await remove(legacyId, headers)).status).toBe(200);
    expect(await db.select().from(account).where(eq(account.id, legacyId))).toMatchObject([
      { accountId: subject, providerId: "google", mailboxEmail: null, scope: null, accessToken: null, refreshToken: null },
    ]);
    expect(await db.select().from(mailRule).where(eq(mailRule.mailboxId, legacyId))).toEqual([]);
    expect(await db.select().from(categorizationItem).where(eq(categorizationItem.mailboxId, legacyId))).toEqual([]);
    expect(await readPayload(payloadId)).toBeNull();
    expect((await app.request(`/v1/mailboxes/${legacyId}`, { headers })).status).toBe(404);
    expect(await (await app.request("/v1/mailboxes", { headers })).json()).toEqual({ mailboxes: [] });
    expect((await remove(legacyId, headers)).status).toBe(404);
    expect((await app.request("/api/auth/get-session", { headers })).status).toBe(200);
  } finally {
    await removePayloads([payloadId]);
    await db.delete(user).where(eq(user.id, owner.user.id));
    await db.delete(user).where(eq(user.id, other.user.id));
  }
});
