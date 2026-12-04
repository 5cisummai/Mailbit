import { randomBytes, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { auth } from "../lib/auth";
import { diagnostic, errorKind, scopeSummary } from "../lib/diagnostics";

type Provider = "google" | "microsoft";
type Flow = {
  provider: Provider;
  trace: string;
  secret: Buffer;
  expires: number;
  status: "pending" | "started" | "failed" | "complete";
  token?: string;
  authorization?: string;
  scopes?: string[];
};

const flows = new Map<string, Flow>();
const path = "/api/auth/desktop";
const ttl = 5 * 60_000;
const origin = new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin;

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
});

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

  const permission = body && typeof body === "object" && "permission" in body ? body.permission : undefined;
  let authorization: string | undefined;
  let scopes: string[] | undefined;
  if (permission !== undefined) {
    if (permission !== "read" && permission !== "modify" && permission !== "send") {
      return c.json({ message: "Unknown mailbox permission." }, 400);
    }
    authorization = c.req.header("Authorization");
    if (!authorization?.startsWith("Bearer ") || !await auth.api.getSession({ headers: new Headers({ Authorization: authorization }) })) {
      return c.json({ message: "Sign in to connect a mailbox." }, 401);
    }
    const gmail = { read: "readonly", modify: "modify", send: "send" };
    const graph = { read: "Mail.Read", modify: "Mail.ReadWrite", send: "Mail.Send" };
    scopes = [provider === "google" ? "https://www.googleapis.com/auth/gmail." + gmail[permission] : graph[permission]];
  }

  for (const [id] of flows) getFlow(id);
  if (flows.size >= 500) return c.json({ message: "Too many pending sign-ins. Try again shortly." }, 429);
  const id = randomBytes(24).toString("hex");
  const secret = randomBytes(32);
  const trace = randomBytes(6).toString("hex");
  flows.set(id, { provider, trace, secret, authorization, scopes, expires: Date.now() + ttl, status: "pending" });
  diagnostic("oauth.flow_created", { provider, trace, mode: scopes ? "link" : "sign_in", ...scopeSummary(scopes?.join(" ")) });
  return c.json({ id, secret: secret.toString("hex"), url: `${origin}${path}/start/${id}` });
});

desktopAuth.get("/start/:id", async (c) => {
  const id = c.req.param("id");
  const flow = getFlow(id);
  if (!flow || flow.status !== "pending") return c.text("This sign-in link has expired or was already used.", 410);
  flow.status = "started";

  try {
    const authorization = flow.authorization;
    delete flow.authorization;
    const endpoint = authorization ? "link-social" : "sign-in/social";
    const response = await auth.handler(new Request(`${origin}/api/auth/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, ...(authorization ? { Authorization: authorization } : {}) },
      body: JSON.stringify({
        provider: flow.provider,
        scopes: flow.scopes,
        additionalParams: flow.provider === "google"
          ? { access_type: "offline", prompt: "consent", include_granted_scopes: "true" }
          : { prompt: "consent" },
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
      mode: flow.scopes ? "link" : "sign_in",
      ...scopeSummary(destination.searchParams.get("scope")),
    });
    const headers = new Headers({ Location: destination.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    for (const cookie of response.headers.getSetCookie()) headers.append("Set-Cookie", cookie);
    return new Response(null, { status: 303, headers });
  } catch (error) {
    flow.status = "failed";
    diagnostic("oauth.authorization_failed", { provider: flow.provider, trace: flow.trace, reason: errorKind(error) });
    return c.text("Mailbit could not start sign-in. Return to the app and try again.", 502);
  }
});

desktopAuth.get("/finish/:id", (c) =>
  getFlow(c.req.param("id"))?.status === "complete"
    ? c.text("Signed in. You can close this tab and return to Mailbit.")
    : c.text("Return to Mailbit to check your sign-in.", 400)
);

desktopAuth.get("/failed/:id", (c) =>
  c.text("Sign-in did not complete. Return to Mailbit and try again.", 400)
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
  if (flow.status === "failed") {
    flows.delete(id);
    return c.json({ message: "Provider sign-in did not complete. Try again." }, 400);
  }
  if (flow.status !== "complete") return c.json({ status: "pending" });
  if (flow.scopes) {
    flows.delete(id);
    return c.json({ status: "complete" });
  }
  const token = flow.token;
  if (!token) return c.json({ message: "This sign-in attempt was already used." }, 410);
  delete flow.token;
  return c.json({ status: "complete", token });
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
  if (!flow || flow.provider !== provider || flow.status !== "started") return response;
  const token = match[1] === "finish" ? response.headers.get("set-auth-token") : null;
  if (token || (flow.scopes && match[1] === "finish")) {
    if (token) flow.token = token;
    flow.status = "complete";
  } else {
    flow.status = "failed";
  }
  diagnostic("oauth.flow_finished", {
    provider: flow.provider,
    trace: flow.trace,
    mode: flow.scopes ? "link" : "sign_in",
    outcome: flow.status,
  });
  return response;
}
