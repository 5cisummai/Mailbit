import { randomBytes, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { auth } from "../lib/auth";
import { diagnostic, errorKind, scopeSummary } from "../lib/diagnostics";
import { ownedMailbox } from "../services/mail";
import { exchangeMailboxAuthorization, mailboxAuthorizationURL, MailboxConnectionError, mailboxSessionLive, saveMailboxGrant } from "../services/mailbox-oauth";

type Provider = "google" | "microsoft";
type Flow = {
  provider: Provider;
  trace: string;
  secret: Buffer;
  expires: number;
  status: "pending" | "started" | "exchanging" | "saving" | "canceled" | "failed" | "complete";
  token?: string;
  mailbox?: {
    userId: string;
    sessionId: string;
    reconnectId?: string;
    loginHint?: string;
    state?: string;
    verifier?: string;
    browserProof?: string;
    mailboxId?: string;
    message?: string;
  };
};

const flows = new Map<string, Flow>();
const path = "/api/auth/desktop";
const ttl = 5 * 60_000;
const origin = new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin;
const callbackPath = path + "/mailbox-callback";

function bearerSession(authorization: string | undefined) {
  if (!authorization?.startsWith("Bearer ")) return null;
  return auth.api.getSession({ headers: new Headers({ Authorization: authorization }) });
}

async function sameSession(flow: NonNullable<Flow["mailbox"]>, authorization: string) {
  const session = await bearerSession(authorization);
  return session?.session.id === flow.sessionId && session.user.id === flow.userId;
}

function getFlow(id: string) {
  const flow = flows.get(id);
  if (flow && flow.expires > Date.now()) return flow;
  flows.delete(id);
}

export const desktopAuth = new Hono();

desktopAuth.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  await next();
}, bodyLimit({ maxSize: 4096 }));

desktopAuth.post("/create", async (c) => {
  const body: unknown = await c.req.json().catch(() => null);
  const provider = body && typeof body === "object" && "provider" in body ? body.provider : undefined;
  if (provider !== "google" && provider !== "microsoft") return c.json({ message: "Unknown sign-in provider." }, 400);

  const configured = provider === "google"
    ? process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    : process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET;
  if (!configured) {
    diagnostic("oauth.provider_unconfigured", { provider });
    return c.json({ message: "This provider needs OAuth credentials on the Mailbit server." }, 503);
  }

  const input = body as Record<string, unknown>;
  if ((input.intent !== undefined && input.intent !== "mailbox") || "permission" in input ||
      (input.mailboxId !== undefined && (input.intent !== "mailbox" || typeof input.mailboxId !== "string" || input.mailboxId.length > 512))) {
    return c.json({ message: "Invalid authorization request." }, 400);
  }
  let mailbox: Flow["mailbox"];
  if (input.intent === "mailbox") {
    const authorization = c.req.header("Authorization");
    const session = await bearerSession(authorization);
    if (!authorization || !session) {
      return c.json({ message: "Sign in to connect a mailbox." }, 401);
    }
    mailbox = { userId: session.user.id, sessionId: session.session.id };
    if (typeof input.mailboxId === "string") {
      const row = await ownedMailbox(session.user.id, input.mailboxId).catch(() => null);
      if (!row || row.providerId !== provider) return c.json({ message: "Mailbox not found." }, 404);
      mailbox.reconnectId = row.id;
      mailbox.loginHint = row.mailboxEmail ?? undefined;
    }
  }

  for (const [id] of flows) getFlow(id);
  if (flows.size >= 500) return c.json({ message: "Too many pending sign-ins. Try again shortly." }, 429);
  const id = randomBytes(24).toString("hex");
  const secret = randomBytes(32);
  const trace = randomBytes(6).toString("hex");
  flows.set(id, { provider, trace, secret, mailbox, expires: Date.now() + ttl, status: "pending" });
  diagnostic("oauth.flow_created", { provider, trace, mode: mailbox ? "link" : "sign_in" });
  return c.json({ id, secret: secret.toString("hex"), url: `${origin}${path}/start/${id}` });
});

desktopAuth.get("/start/:id", async (c) => {
  const id = c.req.param("id");
  const flow = getFlow(id);
  if (!flow || flow.status !== "pending") return c.html(page("This sign-in link has expired or was already used."), 410);
  flow.status = "started";

  try {
    if (flow.mailbox) {
      const mailbox = flow.mailbox;
      if (!await mailboxSessionLive(mailbox.sessionId, mailbox.userId)) throw new Error("Mailbit session expired");
      mailbox.state = `${id}.${randomBytes(32).toString("hex")}`;
      mailbox.verifier = randomBytes(32).toString("base64url");
      mailbox.browserProof = randomBytes(32).toString("hex");
      const url = await mailboxAuthorizationURL(flow.provider, `${origin}${callbackPath}/${flow.provider}`,
        mailbox.state, mailbox.verifier, mailbox.loginHint);
      setCookie(c, `mailbit_connect_${id}`, mailbox.browserProof, {
        httpOnly: true, secure: origin.startsWith("https:"), sameSite: "Lax", path: callbackPath, maxAge: ttl / 1000,
      });
      return c.redirect(url.href, 303);
    }
    const response = await auth.handler(new Request(`${origin}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({
        provider: flow.provider,
        callbackURL: `${origin}${path}/finish/${id}`,
        errorCallbackURL: `${origin}${path}/failed/${id}`,
        disableRedirect: true,
      }),
    }));
    const result = await response.json() as { url?: string };
    if (!response.ok || !result.url) {
      diagnostic("oauth.authorization_rejected", { provider: flow.provider, trace: flow.trace, status: response.status });
    }
    if (!response.ok || !result.url) throw new Error("Provider sign-in did not start.");
    const destination = new URL(result.url);
    if (destination.protocol !== "https:") throw new Error("Invalid provider destination.");
    diagnostic("oauth.authorization_started", {
      provider: flow.provider,
      trace: flow.trace,
      mode: "sign_in",
      ...scopeSummary(destination.searchParams.get("scope")),
    });
    const headers = new Headers({ Location: destination.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    for (const cookie of response.headers.getSetCookie()) headers.append("Set-Cookie", cookie);
    return new Response(null, { status: 303, headers });
  } catch (error) {
    flow.status = "failed";
    diagnostic("oauth.authorization_failed", { provider: flow.provider, trace: flow.trace, reason: errorKind(error) });
    return c.html(page("Mailbit could not start sign-in. Return to the app and try again."), 502);
  }
});

function matchesSecret(expected: string | undefined, actual: string | undefined) {
  return !!expected && !!actual && expected.length === actual.length &&
    Buffer.byteLength(expected) === Buffer.byteLength(actual) &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(actual));
}

function page(message: string) {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Mailbit</title>
<style>
:root { --background:#fcfcfc; --foreground:#1b1b1b; color-scheme:light dark; }
@media (prefers-color-scheme:dark) { :root { --background:#121212; --foreground:#ffffff; } }
html,body { margin:0; min-height:100%; background:var(--background); color:var(--foreground); font-family:system-ui,sans-serif; }
p { margin:2.5rem 1.5rem 0; text-align:center; }
</style>
<p>${message}</p>
</html>`;
}

desktopAuth.get("/mailbox-callback/:provider", async (c) => {
  const state = c.req.query("state");
  const id = /^([a-f0-9]{48})\.[a-f0-9]{64}$/.exec(state ?? "")?.[1];
  const flow = id ? getFlow(id) : undefined;
  const mailbox = flow?.mailbox;
  if (!id || !flow || !mailbox || flow.status !== "started" || c.req.param("provider") !== flow.provider ||
      !matchesSecret(mailbox.state, state) || !matchesSecret(mailbox.browserProof, getCookie(c, `mailbit_connect_${id}`)) ||
      !mailbox.verifier) return c.html(page("Invalid or expired mailbox connection. Return to Mailbit."), 400);
  deleteCookie(c, `mailbit_connect_${id}`, { path: callbackPath });
  flow.status = "exchanging";
  const code = c.req.query("code");
  if (!code || c.req.query("error")) {
    flow.status = c.req.query("error") === "access_denied" ? "canceled" : "failed";
    return c.html(page("Mailbox connection did not complete. Return to Mailbit."));
  }
  try {
    if (!await mailboxSessionLive(mailbox.sessionId, mailbox.userId)) throw new MailboxConnectionError("Your Mailbit session changed. Try again.");
    const grant = await exchangeMailboxAuthorization(flow.provider, `${origin}${callbackPath}/${flow.provider}`, code, mailbox.verifier);
    if (getFlow(id) !== flow || (flow.status as Flow["status"]) === "canceled") {
      return c.html(page("Mailbox connection was canceled or expired."));
    }
    flow.status = "saving";
    mailbox.mailboxId = await saveMailboxGrant(mailbox.userId, flow.provider, grant, {
      sessionId: mailbox.sessionId, reconnectId: mailbox.reconnectId, isCurrent: () => getFlow(id) === flow,
    });
    flow.status = "complete";
    return c.html(page("Mailbox connected. You can close this tab and return to Mailbit."));
  } catch (error) {
    if ((flow.status as Flow["status"]) !== "canceled") flow.status = "failed";
    if (error instanceof MailboxConnectionError) mailbox.message = error.message;
    return c.html(page("Could not connect this mailbox. Return to Mailbit for details."), 400);
  }
});

desktopAuth.get("/finish/:id", (c) =>
  getFlow(c.req.param("id"))?.status === "complete"
    ? c.html(page("Signed in. You can close this tab and return to Mailbit."))
    : c.html(page("Return to Mailbit to check your sign-in."), 400)
);

desktopAuth.get("/failed/:id", (c) =>
  c.html(page("Sign-in did not complete. Return to Mailbit and try again."), 400)
);

desktopAuth.post("/poll/:id", async (c) => {
  const id = c.req.param("id");
  const body: unknown = await c.req.json().catch(() => null);
  const flow = getFlow(id);
  const secret = body && typeof body === "object" && "secret" in body ? body.secret : undefined;
  if (!flow || typeof secret !== "string" || !/^[a-f0-9]{64}$/.test(secret)
    || !timingSafeEqual(flow.secret, Buffer.from(secret, "hex"))) {
    return c.json({ message: "This sign-in attempt expired. Try again." }, 410);
  }
  if (flow.mailbox) {
    const authorization = c.req.header("Authorization");
    if (!authorization || !await sameSession(flow.mailbox, authorization)) {
      return c.json({ message: "Your Mailbit session changed. Try again." }, 401);
    }
    if (flow.status === "complete") return c.json({ status: "complete", mailboxId: flow.mailbox.mailboxId });
    if (flow.status === "canceled") return c.json({ status: "canceled" });
    if (flow.status === "failed") return c.json({ status: "failed", message: flow.mailbox.message ?? "Could not connect the mailbox." });
    return c.json({ status: "pending" });
  }
  if (flow.status === "failed") {
    flows.delete(id);
    return c.json({ message: "Provider sign-in did not complete. Try again." }, 400);
  }
  if (flow.status !== "complete") return c.json({ status: "pending" });
  const token = flow.token;
  if (!token) return c.json({ message: "This sign-in attempt was already used." }, 410);
  delete flow.token;
  return c.json({ status: "complete", token });
});

desktopAuth.post("/cancel/:id", async (c) => {
  const flow = getFlow(c.req.param("id"));
  const body = await c.req.json().catch(() => null);
  const authorization = c.req.header("Authorization");
  if (!flow || !matchesSecret(flow.secret.toString("hex"), typeof body?.secret === "string" ? body.secret : undefined)) return c.body(null, 404);
  if (!flow.mailbox) {
    flows.delete(c.req.param("id"));
    return c.body(null, 204);
  }
  if (!authorization || !await sameSession(flow.mailbox, authorization)) return c.body(null, 404);
  if (flow.status === "saving" || flow.status === "complete") return c.body(null, 409);
  if (flow.status !== "failed") flow.status = "canceled";
  return c.body(null, 204);
});

export async function handleAuth(request: Request) {
  const requestUrl = new URL(request.url);
  const response = await auth.handler(request);
  const provider = requestUrl.pathname.match(/^\/api\/auth\/callback\/(google|microsoft)$/)?.[1];
  if (provider) {
    const rawError = requestUrl.searchParams.get("error");
    const knownErrors = ["access_denied", "invalid_scope", "consent_required", "login_required"];
    diagnostic("oauth.callback_received", {
      provider,
      status: response.status,
      providerError: rawError ? (knownErrors.includes(rawError) ? rawError : "other") : null,
    });
  }
  const location = response.headers.get("location");
  if (!provider || !location || response.status < 300 || response.status >= 400) return response;
  const destination = new URL(location, origin);
  if (destination.origin !== origin) return response;
  const match = destination.pathname.match(/^\/api\/auth\/desktop\/(finish|failed)\/([a-f0-9]{48})$/);
  if (!match) return response;
  const flow = getFlow(match[2]);
  if (!flow || flow.mailbox || flow.provider !== provider || flow.status !== "started") return response;
  const token = match[1] === "finish" ? response.headers.get("set-auth-token") : null;
  if (token) {
    if (token) flow.token = token;
    flow.status = "complete";
  } else {
    flow.status = "failed";
  }
  diagnostic("oauth.flow_finished", {
    provider: flow.provider,
    trace: flow.trace,
    mode: "sign_in",
    outcome: flow.status,
  });
  return response;
}
