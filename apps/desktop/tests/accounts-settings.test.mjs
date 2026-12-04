import { expect, test } from "bun:test";
import { accountDetails, authorizeProvider, loadAccounts } from "../src/lib/settings/accounts.ts";

test("mailboxes are loaded through the existing endpoint with cancellation", async () => {
  const mailboxes = [{ id: "one", provider: "google", email: "one@example.com", connected: true, canModify: false, canSend: true }];
  const calls = [];
  const request = async (path, options) => {
    calls.push({ path, options });
    return { mailboxes };
  };
  const signal = new AbortController().signal;

  expect(await loadAccounts(request, signal)).toEqual(mailboxes);
  expect(calls).toEqual([{ path: "/v1/mailboxes", options: { signal } }]);
});

test("empty responses and errors are preserved for the settings card", async () => {
  const signal = new AbortController().signal;
  expect(await loadAccounts(async () => ({ mailboxes: [] }), signal)).toEqual([]);
  await expect(loadAccounts(async () => { throw new Error("Offline"); }, signal)).rejects.toThrow("Offline");
});

test("mailbox identity and each permission reflect the server response", () => {
  const mailbox = { id: "one", provider: "google", email: "one@example.com", connected: true, canModify: false, canSend: true };
  expect(accountDetails(mailbox)).toEqual({
    provider: "Gmail",
    identity: "one@example.com",
    read: "Read access granted",
    modify: "Modify access not granted",
    send: "Send access granted",
  });
  expect(accountDetails({ ...mailbox, id: "two", provider: "microsoft", email: null, connected: false, canModify: true, canSend: false })).toEqual({
    provider: "Outlook",
    identity: "Email unavailable · Mailbox ID: two",
    read: "Read access not granted",
    modify: "Modify access granted",
    send: "Send access not granted",
  });
});

function authorizationFixture() {
  const id = "a".repeat(48);
  const secret = "b".repeat(64);
  const calls = [];
  let token = "session";
  let closed = false;
  const windowCalls = [];
  const options = {
    apiOrigin: "https://mailbit.example",
    getToken: () => token,
    signal: new AbortController().signal,
    openWindow: () => {
      windowCalls.push("created");
      return {
        open: async (url) => { windowCalls.push(url); },
        isClosed: () => closed,
        close: () => { windowCalls.push("closed"); },
      };
    },
    request: async (path, init) => {
      calls.push({ path, init });
      if (path === "/api/auth/desktop/create") {
        return { id, secret, url: `https://mailbit.example/api/auth/desktop/start/${id}` };
      }
      return { status: "complete", token: "unexpected-token" };
    },
  };
  return {
    id, secret, calls, windowCalls, options,
    setToken: (next) => { token = next; },
    setClosed: () => { closed = true; },
  };
}

test("authenticated provider authorization preserves the session and requests the chosen permission", async () => {
  const f = authorizationFixture();
  const result = authorizeProvider("google", "modify", f.options);
  expect(f.windowCalls).toEqual(["created"]);
  await result;
  expect(f.options.getToken()).toBe("session");
  expect(f.windowCalls).toEqual(["created", `https://mailbit.example/api/auth/desktop/start/${f.id}`]);
  expect(f.calls.map(({ path }) => path)).toEqual([
    "/api/auth/desktop/create",
    `/api/auth/desktop/poll/${f.id}`,
  ]);
  expect(JSON.parse(f.calls[0].init.body)).toEqual({ provider: "google", permission: "modify" });
  expect(f.calls[0].init.headers.Authorization).toBe("Bearer session");
  expect(JSON.parse(f.calls[1].init.body)).toEqual({ secret: f.secret });
});

test("rejects foreign authorization addresses without opening them", async () => {
  const f = authorizationFixture();
  f.options.request = async () => ({ id: f.id, secret: f.secret, url: `https://evil.example/api/auth/desktop/start/${f.id}` });
  await expect(authorizeProvider("microsoft", "read", f.options)).rejects.toThrow("invalid authorization address");
  expect(f.windowCalls).toEqual(["created", "closed"]);
});

test("does not continue when the signed-in session changes", async () => {
  const f = authorizationFixture();
  f.options.request = async () => {
    f.setToken("another session");
    return { id: f.id, secret: f.secret, url: `https://mailbit.example/api/auth/desktop/start/${f.id}` };
  };
  await expect(authorizeProvider("google", "send", f.options)).rejects.toThrow("session changed");
  expect(f.windowCalls).toEqual(["created", "closed"]);
});

test("closed windows and server errors fail without reporting success", async () => {
  const f = authorizationFixture();
  const request = f.options.request;
  f.options.request = async (path, init) => path.endsWith("/create") ? request(path, init) : { status: "pending" };
  f.setClosed();
  await expect(authorizeProvider("google", "read", f.options)).rejects.toThrow("window was closed");
  expect(f.windowCalls.at(-1)).toBe("closed");

  const failed = authorizationFixture();
  failed.options.request = async () => { throw new Error("Offline"); };
  await expect(authorizeProvider("microsoft", "send", failed.options)).rejects.toThrow("Offline");
  expect(failed.windowCalls).toEqual(["created", "closed"]);
});

test("cancelled and unsigned-in attempts do not open a window", async () => {
  const cancelled = authorizationFixture();
  const controller = new AbortController();
  controller.abort();
  cancelled.options.signal = controller.signal;
  await expect(authorizeProvider("google", "read", cancelled.options)).rejects.toThrow();
  expect(cancelled.windowCalls).toEqual([]);
  const unsigned = authorizationFixture();
  unsigned.setToken(null);
  await expect(authorizeProvider("google", "read", unsigned.options)).rejects.toThrow("Sign in");
  expect(unsigned.windowCalls).toEqual([]);
});

test("cancellation during authorization closes the browser window", async () => {
  const f = authorizationFixture();
  const controller = new AbortController();
  f.options.signal = controller.signal;
  const request = f.options.request;
  f.options.request = async (path, init) => {
    if (path.endsWith("/create")) return request(path, init);
    controller.abort();
    return { status: "complete" };
  };
  await expect(authorizeProvider("google", "read", f.options)).rejects.toThrow();
  expect(f.windowCalls.at(-1)).toBe("closed");
});
