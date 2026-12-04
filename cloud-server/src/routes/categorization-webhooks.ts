import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { incomingSyncEnabled, requestGmailSync, requestOutlookSync } from "../services/categorization-sync";

const webhooks = new Hono();
const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

webhooks.use("*", async (c, next) => {
  if (!incomingSyncEnabled()) return c.notFound();
  await next();
}, bodyLimit({ maxSize: 256 * 1024 }));

webhooks.post("/gmail", async (c) => {
  const audience = process.env.CATEGORIZATION_GMAIL_PUSH_AUDIENCE;
  const serviceAccount = process.env.CATEGORIZATION_GMAIL_PUSH_SERVICE_ACCOUNT;
  const token = /^Bearer (\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
  if (!audience || !serviceAccount || !token) return c.body(null, 401);
  try {
    const { payload } = await jwtVerify(token, googleKeys, {
      audience, issuer: ["https://accounts.google.com", "accounts.google.com"], algorithms: ["RS256"],
    });
    if (payload.email !== serviceAccount || payload.email_verified !== true) return c.body(null, 401);
  } catch {
    return c.body(null, 401);
  }
  const body = await c.req.json().catch(() => null);
  let email: unknown;
  try {
    if (typeof body?.message?.data !== "string") return c.body(null, 400);
    email = JSON.parse(Buffer.from(body.message.data, "base64url").toString("utf8")).emailAddress;
  } catch {
    return c.body(null, 400);
  }
  if (typeof email !== "string" || !email.includes("@") || email.length > 254) return c.body(null, 400);
  await requestGmailSync(email);
  return c.body(null, 204);
});

webhooks.post("/outlook", async (c) => {
  const validation = c.req.query("validationToken");
  if (validation) return c.text(validation);
  const body = await c.req.json().catch(() => null);
  if (!Array.isArray(body?.value)) return c.body(null, 400);
  for (const notification of body.value) {
    const { subscriptionId, clientState, lifecycleEvent } = notification ?? {};
    if (typeof subscriptionId !== "string" || typeof clientState !== "string") continue;
    await requestOutlookSync(subscriptionId, clientState, lifecycleEvent);
  }
  return c.body(null, 202);
});

export default webhooks;
