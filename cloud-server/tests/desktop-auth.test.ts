import { expect, test } from "bun:test";
import app from "../src/app";

test("email and password sign-up and sign-in are disabled", async () => {
  const headers = { "content-type": "application/json", origin: "http://localhost:1420" };
  const body = JSON.stringify({
    email: `${crypto.randomUUID()}@example.test`,
    name: "Should Fail",
    password: "temporary-password-123",
  });
  expect((await app.request("/api/auth/sign-up/email", { method: "POST", headers, body })).status).toBe(404);
  expect((await app.request("/api/auth/sign-in/email", {
    method: "POST",
    headers,
    body: JSON.stringify({ email: "nobody@example.test", password: "temporary-password-123" }),
  })).status).toBe(404);
});

test("desktop OAuth start is single-use and handoff secrets are required", async () => {
  const oldClientId = process.env.GOOGLE_CLIENT_ID;
  const oldClientSecret = process.env.GOOGLE_CLIENT_SECRET;
  process.env.GOOGLE_CLIENT_ID = "integration-test-client";
  process.env.GOOGLE_CLIENT_SECRET = "integration-test-secret";

  try {
    const created = await app.request("/api/auth/desktop/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "google" }),
    });
    expect(created.status).toBe(200);
    expect(created.headers.get("cache-control")).toBe("no-store");
    expect(created.headers.get("referrer-policy")).toBe("no-referrer");
    const flow = await created.json() as { id: string; secret: string };

    const poll = (secret: string) => app.request(`/api/auth/desktop/poll/${flow.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret }),
    });
    expect((await poll("0".repeat(64))).status).toBe(410);

    // Better Auth builds the authorization URL locally; no provider request is made.
    const started = await app.request(`/api/auth/desktop/start/${flow.id}`);
    expect(started.status).toBe(303);
    expect(new URL(started.headers.get("location")!).hostname).toBe("accounts.google.com");
    expect((await app.request(`/api/auth/desktop/start/${flow.id}`)).status).toBe(410);
    expect((await poll(flow.secret)).status).toBe(200);
    expect(await (await poll(flow.secret)).json()).toEqual({ status: "pending" });
    const failedPage = await app.request(`/api/auth/desktop/failed/${flow.id}`);
    expect(failedPage.status).toBe(400);
    expect(failedPage.headers.get("content-type")).toMatch(/text\/html/);
    expect(await failedPage.text()).toContain("Sign-in did not complete. Return to Mailbit and try again.");
    const finishPage = await app.request(`/api/auth/desktop/finish/${flow.id}`);
    expect(finishPage.status).toBe(400);
    expect(finishPage.headers.get("content-type")).toMatch(/text\/html/);
    expect(await finishPage.text()).toContain("Return to Mailbit to check your sign-in.");
  } finally {
    if (oldClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = oldClientId;
    if (oldClientSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = oldClientSecret;
  }
});
