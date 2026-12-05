import { session, user } from "../src/db/auth-schema";
import { db } from "../src/db/client";

/** Insert a disposable Mailbit user + bearer session for integration tests. */
export async function createTestSession(overrides?: { name?: string; email?: string }) {
  const id = crypto.randomUUID();
  const token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
  const email = overrides?.email ?? `${id}@example.test`;
  const name = overrides?.name ?? "Test User";
  const now = new Date();
  await db.insert(user).values({ id, name, email, emailVerified: true, createdAt: now, updatedAt: now });
  await db.insert(session).values({
    id: crypto.randomUUID(),
    token,
    userId: id,
    expiresAt: new Date(Date.now() + 60 * 60_000),
    createdAt: now,
    updatedAt: now,
  });
  return {
    user: { id, email, name },
    token,
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
  };
}
