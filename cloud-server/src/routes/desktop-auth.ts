import { randomBytes, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { auth } from "../lib/auth";

type Provider = "google" | "microsoft";
type Flow = {
  provider: Provider;
  secret: Buffer;
  expires: number;
  status: "pending" | "started" | "failed" | "complete";
  token?: string;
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
  if (!configured) return c.json({ message: "This provider needs OAuth credentials on the Mailbit server." }, 503);

  for (const [id] of flows) getFlow(id);
  if (flows.size >= 500) return c.json({ message: "Too many pending sign-ins. Try again shortly." }, 429);
  const id = randomBytes(24).toString("hex");
  const secret = randomBytes(32);
  flows.set(id, { provider, secret, expires: Date.now() + ttl, status: "pending" });
  return c.json({ id, secret: secret.toString("hex"), url: `${origin}${path}/start/${id}` });
});

desktopAuth.get("/start/:id", async (c) => {
  const id = c.req.param("id");
  const flow = getFlow(id);
  if (!flow || flow.status !== "pending") return c.text("This sign-in link has expired or was already used.", 410);
  flow.status = "started";

  try {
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
    if (!response.ok || !result.url) throw new Error("Provider sign-in did not start.");
    const destination = new URL(result.url);
    if (destination.protocol !== "https:") throw new Error("Invalid provider destination.");
    const headers = new Headers({ Location: destination.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    for (const cookie of response.headers.getSetCookie()) headers.append("Set-Cookie", cookie);
    return new Response(null, { status: 303, headers });
  } catch {
    flow.status = "failed";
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
  const token = flow.token;
  if (!token) return c.json({ message: "This sign-in attempt was already used." }, 410);
  delete flow.token;
  return c.json({ status: "complete", token });
});

export async function handleAuth(request: Request) {
  const response = await auth.handler(request);
  const provider = new URL(request.url).pathname.match(/^\/api\/auth\/callback\/(google|microsoft)$/)?.[1];
  const location = response.headers.get("location");
  if (!provider || !location || response.status < 300 || response.status >= 400) return response;
  const destination = new URL(location, origin);
  if (destination.origin !== origin) return response;
  const match = destination.pathname.match(/^\/api\/auth\/desktop\/(finish|failed)\/([a-f0-9]{48})$/);
  if (!match) return response;
  const flow = getFlow(match[2]);
  if (!flow || flow.provider !== provider || flow.status !== "started") return response;
  const token = match[1] === "finish" ? response.headers.get("set-auth-token") : null;
  if (token) {
    flow.token = token;
    flow.status = "complete";
  } else {
    flow.status = "failed";
  }
  return response;
}
