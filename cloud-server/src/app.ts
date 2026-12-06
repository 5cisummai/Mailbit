import categorizationWebhooks from "./routes/categorization-webhooks";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { desktopAuth, handleAuth } from "./routes/desktop-auth";
import { sessionMiddleware } from "./middleware/session";
import mailboxes from "./routes/v1/mailboxes";
import { agentChatRoutes } from "./routes/v1/agent";
import remoteImages from "./routes/v1/remote-images";
import settings from "./routes/v1/settings";
import account from "./routes/v1/account";
import { billingRoutes, stripeWebhook } from "./routes/v1/billing";
import { createRateLimit } from "./middleware/rate-limit";
import { databaseReady } from "./services/readiness";
import type { AppEnv } from "./types/context";

const app = new Hono<AppEnv>();
const allowedOrigins = new Set([
  ...(process.env.CORS_ORIGIN ?? "http://localhost:1420").split(",").map((origin) => origin.trim()),
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
]);
const corsOrigin = (origin: string) => allowedOrigins.has(origin) ? origin : null;

app.use(
  "/api/auth/*",
  cors({
    origin: corsOrigin,
    credentials: true,
  }),
);

app.use(
  "/v1/*",
  cors({
    origin: corsOrigin,
    credentials: true,
  }),
);
// The Bun HTTP entry point always supplies a transport identity.
const rateLimit = createRateLimit();
app.use("*", (c, next) => c.env?.clientIP === undefined ? next() : rateLimit(c, next));

app.route("/api/auth/desktop", desktopAuth);
app.all("/api/auth/*", (c) => handleAuth(c.req.raw));

app.route("/v1/mailboxes", mailboxes);
app.route("/v1/agent", agentChatRoutes());
app.route("/v1/remote-images", remoteImages);
app.route("/v1/settings", settings);
app.route("/v1/account", account);
app.route("/v1/billing", billingRoutes);

app.route("/webhooks/categorization", categorizationWebhooks);
app.route("/webhooks/stripe", stripeWebhook);

app.get("/live", (c) => c.json({ status: "ok" }));
app.get("/health", async (c) => {
  c.header("Cache-Control", "no-store");
  return await databaseReady()
    ? c.json({ status: "ok" })
    : c.json({ status: "unavailable" }, 503);
});

app.get("/api/me", sessionMiddleware, (c) => {
  const session = c.get("session");

  if (!session) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  return c.json({ user: session.user });
});

export default app;
