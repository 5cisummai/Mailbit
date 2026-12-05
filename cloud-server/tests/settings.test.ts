import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import app from "../src/app";
import { userSettings } from "../src/db/app-schema";
import { user } from "../src/db/auth-schema";
import { db } from "../src/db/client";

const users: { id: string; token: string }[] = [];

beforeAll(async () => {
  for (let i = 0; i < 2; i++) {
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:1420" },
      body: JSON.stringify({ email: `settings-${crypto.randomUUID()}@example.test`, name: "Settings Test", password: "temporary-password-123" }),
    });
    if (!response.ok) throw new Error(`Test account creation failed: ${response.status}`);
    const result = await response.json() as { user: { id: string }; token: string };
    users.push({ id: result.user.id, token: result.token });
  }
});

afterAll(async () => {
  for (const { id } of users) await db.delete(user).where(eq(user.id, id));
});

function request(method: "GET" | "PATCH", token?: string, body?: string, contentType = "application/json") {
  return app.request("/v1/settings", {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "content-type": contentType }),
    },
    body,
  });
}

test("settings require a session and are private per user", async () => {
  expect((await request("GET")).status).toBe(401);
  expect((await request("PATCH", undefined, JSON.stringify({ appearance: "dark" }))).status).toBe(401);
  const first = await request("GET", users[0]!.token);
  expect(first.headers.get("cache-control")).toBe("no-store");
  expect(await first.json()).toEqual({ settings: {} });
  const updated = await request("PATCH", users[0]!.token, JSON.stringify({ appearance: "dark", mailListLabels: true }));
  expect(updated.status).toBe(200);
  expect(updated.headers.get("cache-control")).toBe("no-store");
  expect(await updated.json()).toEqual({ settings: { appearance: "dark", mailListLabels: true } });
  expect(await (await request("GET", users[1]!.token)).json()).toEqual({ settings: {} });
  await request("PATCH", users[1]!.token, JSON.stringify({ appearance: "light" }));
  expect(await (await request("GET", users[0]!.token)).json()).toEqual({ settings: { appearance: "dark", mailListLabels: true } });
});

test("validates the entire patch and rejects secrets and device-local keys", async () => {
  const token = users[0]!.token;
  for (const invalid of [
    "null", "[]", "{}", "{",
    JSON.stringify({ appearance: "blue" }),
    JSON.stringify({ mailListLabels: "true" }),
    JSON.stringify({ plainTextReading: null }),
    JSON.stringify({ appearance: "light", accessToken: "secret" }),
    JSON.stringify({ mailListView: "full" }),
    JSON.stringify({ remoteImageMode: "proxy" }),
    '{"__proto__":{"appearance":"dark"}}',
  ]) {
    expect((await request("PATCH", token, invalid)).status).toBe(400);
  }
  expect((await request("PATCH", token, '{"appearance":"light"}', "text/plain")).status).toBe(415);
  expect((await request("PATCH", token, JSON.stringify({ appearance: "x".repeat(5000) }))).status).toBe(413);
  expect(await (await request("GET", token)).json()).toEqual({ settings: { appearance: "dark", mailListLabels: true } });
});

test("partial updates preserve other keys and accept all supported preferences", async () => {
  const token = users[0]!.token;
  const values = {
    appearance: "system",
    primaryColor: "violet",
    mailListDensity: "compact",
    mailListLabels: false,
    mailListSnippets: true,
    mailListAvatars: "photos",
    readingTextSize: "large",
    markRead: "manual",
    plainTextReading: true,
  };
  expect((await request("PATCH", token, JSON.stringify(values))).status).toBe(200);
  const [left, right] = await Promise.all([
    request("PATCH", token, JSON.stringify({ appearance: "light" })),
    request("PATCH", token, JSON.stringify({ primaryColor: "teal" })),
  ]);
  expect(left.status).toBe(200);
  expect(right.status).toBe(200);
  expect(await (await request("GET", token)).json()).toEqual({
    settings: { ...values, appearance: "light", primaryColor: "teal" },
  });
});

test("cloud analytics is off by default, requires authentication, and keeps its ID private", async () => {
  function analytics(token?: string, patch?: object) {
    return app.request("/v1/settings/analytics", {
      method: patch ? "PUT" : "GET",
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(patch ? { "content-type": "application/json" } : {}),
      },
      body: patch ? JSON.stringify(patch) : undefined,
    });
  }
  const first = users[0]!;
  expect((await analytics()).status).toBe(401);
  expect(await (await analytics(first.token)).json()).toEqual({ enabled: false });
  expect((await analytics(first.token, { enabled: true, email: "private@example.test" })).status).toBe(400);
  expect(await (await analytics(first.token, { enabled: true })).json()).toEqual({ enabled: true });
  const [row] = await db.select().from(userSettings).where(eq(userSettings.userId, first.id));
  expect(row?.cloudAnalyticsId).toMatch(/^[0-9a-f-]{36}$/);
  expect(await (await analytics(users[1]!.token)).json()).toEqual({ enabled: false });
  expect(await (await analytics(first.token, { enabled: false })).json()).toEqual({ enabled: false });
  expect(await (await analytics(first.token)).json()).toEqual({ enabled: false });
});

test("deleting a user cascades to settings", async () => {
  const { id } = users[1]!;
  await db.delete(user).where(eq(user.id, id));
  expect(await db.select().from(userSettings).where(eq(userSettings.userId, id))).toEqual([]);
});
