import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import app from "../src/app";
import { account, user } from "../src/db/auth-schema";
import { db } from "../src/db/client";

async function signup() {
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { origin: "http://localhost:1420", "content-type": "application/json" },
    body: JSON.stringify({
      name: "Mailbit user", email: `${crypto.randomUUID()}@login.example.test`, password: "test-password-123",
    }),
  });
  expect(response.status).toBe(200);
  const result = await response.json() as { user: { id: string }; token: string };
  return { ...result.user, headers: { authorization: `Bearer ${result.token}`, "content-type": "application/json" } };
}

test("two Gmail grants stay distinct, reconnect preserves the mailbox ID, and sending uses that ID", async () => {
  const owner = await signup();
  const other = await signup();
  const originalFetch = globalThis.fetch;
  const updates: string[] = [];
  let exchanges = 0;
  let revoked = false;
  globalThis.fetch = (async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const token = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
      .get("authorization")?.replace("Bearer ", "");
    if (url.hostname === "oauth2.googleapis.com") {
      const body = new URLSearchParams(input instanceof Request ? await input.text() : String(init?.body));
      if (body.get("grant_type") === "refresh_token") {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      exchanges++;
      const code = body.get("code");
      expect(body.get("code_verifier")).toBeTruthy();
      return Response.json({
        access_token: code, refresh_token: `refresh-${code}`, expires_in: 3600, token_type: "Bearer",
        scope: code === "second" ? "https://www.googleapis.com/auth/gmail.modify" :
          "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send",
      });
    }
    if (url.hostname === "openidconnect.googleapis.com") {
      const subject = token === "first-reconnect" ? "first" : token;
      return Response.json({ sub: subject, email: `${subject}@mail.example.test` });
    }
    if (url.hostname === "gmail.googleapis.com") {
      if (url.pathname.endsWith("/profile")) return revoked ? new Response(null, { status: 401 }) : Response.json({});
      if (url.pathname.endsWith("/send")) {
        updates.push(token ?? "");
        return Response.json({ id: "sent" });
      }
    }
    throw new Error("Unexpected provider request");
  }) as typeof fetch;
  const base = "/api/auth/desktop";
  const post = (path: string, body: unknown, headers = owner.headers) =>
    app.request(base + path, { method: "POST", headers, body: JSON.stringify(body) });
  async function start(mailboxId?: string) {
    const create = await post("/create", { intent: "mailbox", provider: "google", mailboxId });
    expect(create.status).toBe(200);
    const { id, secret } = await create.json() as { id: string; secret: string };
    const browser = await app.request(`${base}/start/${id}`);
    expect(browser.status).toBe(303);
    const url = new URL(browser.headers.get("location")!);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toContain("gmail.send");
    const state = url.searchParams.get("state")!;
    const cookie = browser.headers.getSetCookie()[0]!.split(";")[0]!;
    return {
      id, secret,
      poll: (headers = owner.headers) => post(`/poll/${id}`, { secret }, headers),
      callback: (code: string, browserCookie = cookie) =>
        app.request(`${base}/mailbox-callback/google?${new URLSearchParams({ state, code })}`, { headers: { cookie: browserCookie } }),
    };
  }
  try {
    expect((await post("/create", { provider: "google", intent: "mailbox" }, { ...owner.headers, authorization: "" })).status).toBe(401);
    const signin = await post("/create", { provider: "google" });
    const login = await signin.json() as { id: string };
    const loginBrowser = await app.request(`${base}/start/${login.id}`);
    expect(new URL(loginBrowser.headers.get("location")!).searchParams.get("scope")).not.toContain("gmail.");

    const first = await start();
    expect(await (await first.poll()).json()).toEqual({ status: "pending" });
    expect((await first.poll(other.headers)).status).toBe(401);
    expect((await first.callback("first", "")).status).toBe(400);
    expect(exchanges).toBe(0);
    expect((await first.callback("first")).status).toBe(200);
    const { mailboxId: firstId } = await (await first.poll()).json() as { mailboxId: string };
    expect((await first.callback("first")).status).toBe(400);
    const second = await start();
    expect((await second.callback("second")).status).toBe(200);
    const { mailboxId: secondId } = await (await second.poll()).json() as { mailboxId: string };
    expect(secondId).not.toBe(firstId);
    const reconnect = await start(firstId);
    expect((await reconnect.callback("first-reconnect")).status).toBe(200);
    expect(await (await reconnect.poll()).json()).toEqual({ status: "complete", mailboxId: firstId });

    const wrong = await start(firstId);
    expect((await wrong.callback("second")).status).toBe(400);
    expect(await (await wrong.poll()).json()).toMatchObject({ status: "failed", message: expect.stringContaining("same mailbox") });
    const canceled = await start();
    expect((await post(`/cancel/${canceled.id}`, { secret: canceled.secret })).status).toBe(204);
    expect(await (await canceled.poll()).json()).toEqual({ status: "canceled" });
    expect((await canceled.callback("first")).status).toBe(400);

    const linked = await db.select().from(account).where(eq(account.userId, owner.id));
    expect(linked.filter(({ providerId }) => providerId === "mailbox-google")).toHaveLength(2);
    expect(linked.some(({ providerId }) => providerId === "google")).toBe(false);
    expect(linked.find(({ id }) => id === firstId)?.accessToken).not.toBe("first-reconnect");
    const list = await app.request("/v1/mailboxes", { headers: owner.headers });
    const { mailboxes } = await list.json() as { mailboxes: unknown[] };
    expect(mailboxes).toHaveLength(2);
    expect(mailboxes).toContainEqual(expect.objectContaining({ id: firstId, email: "first@mail.example.test", canSend: true, status: "connected" }));
    expect(mailboxes).toContainEqual(expect.objectContaining({ id: secondId, email: "second@mail.example.test", canSend: false }));
    const send = (id: string, headers = owner.headers) => app.request(`/v1/mailboxes/${id}/messages/send`, {
      method: "POST", headers, body: JSON.stringify({ to: ["test@example.test"], subject: "Test", body: "Synthetic message" }),
    });
    expect((await send(firstId, other.headers)).status).toBe(404);
    expect((await send(secondId)).status).toBe(403);
    expect((await send(firstId)).status).toBe(202);
    expect(updates).toEqual(["first-reconnect"]);
    revoked = true;
    const details = await app.request(`/v1/mailboxes/${firstId}`, { headers: owner.headers });
    expect(await details.json()).toMatchObject({ mailbox: {
      id: firstId, email: "first@mail.example.test", connected: false, status: "needs_reconnect",
    } });
    const signedOut = await start();
    const exchangedBeforeSignOut = exchanges;
    expect((await app.request("/api/auth/sign-out", { method: "POST", headers: owner.headers })).status).toBe(200);
    expect((await signedOut.callback("third")).status).toBe(400);
    expect(exchanges).toBe(exchangedBeforeSignOut);
  } finally {
    globalThis.fetch = originalFetch;
    await db.delete(user).where(eq(user.id, owner.id));
    await db.delete(user).where(eq(user.id, other.id));
  }
}, 15_000);

test("Outlook uses the provider account ID and retains the granted scope subset", async () => {
  const owner = await signup();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === "login.microsoftonline.com" && url.pathname.endsWith("/token")) {
      return Response.json({
        access_token: "outlook-fixture", refresh_token: "outlook-refresh-fixture",
        token_type: "Bearer", expires_in: 3600, scope: "Mail.ReadWrite User.Read",
      });
    }
    if (url.hostname === "graph.microsoft.com") {
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer outlook-fixture");
      if (url.pathname === "/v1.0/me") {
        return Response.json({ id: "outlook-stable-fixture", mail: "second@outlook.example.test" });
      }
      if (url.pathname === "/v1.0/me/mailFolders/inbox") return Response.json({ id: "inbox" });
    }
    throw new Error("Unexpected provider request");
  }) as typeof fetch;
  const base = "/api/auth/desktop";
  try {
    const created = await app.request(`${base}/create`, {
      method: "POST", headers: owner.headers,
      body: JSON.stringify({ provider: "microsoft", intent: "mailbox" }),
    });
    expect(created.status).toBe(200);
    const { id, secret } = await created.json() as { id: string; secret: string };
    const start = await app.request(`${base}/start/${id}`);
    const authorization = new URL(start.headers.get("location")!);
    expect(authorization.searchParams.get("prompt")).toBe("select_account");
    expect(authorization.searchParams.get("scope")).toContain("Mail.Send");
    const query = new URLSearchParams({ state: authorization.searchParams.get("state")!, code: "outlook-code" });
    const result = await app.request(`${base}/mailbox-callback/microsoft?${query}`, {
      headers: { cookie: start.headers.getSetCookie()[0]!.split(";")[0]! },
    });
    expect(result.status).toBe(200);
    const poll = await app.request(`${base}/poll/${id}`, {
      method: "POST", headers: owner.headers, body: JSON.stringify({ secret }),
    });
    const { mailboxId } = await poll.json() as { mailboxId: string };
    const [row] = await db.select().from(account).where(eq(account.id, mailboxId));
    expect(row).toMatchObject({ accountId: "outlook-stable-fixture", providerId: "mailbox-microsoft", userId: owner.id });
    const detail = await app.request(`/v1/mailboxes/${mailboxId}`, { headers: owner.headers });
    expect(await detail.json()).toMatchObject({ mailbox: {
      status: "connected", provider: "microsoft", email: "second@outlook.example.test", canModify: true, canSend: false,
    } });
  } finally {
    globalThis.fetch = originalFetch;
    await db.delete(user).where(eq(user.id, owner.id));
  }
}, 15_000);
