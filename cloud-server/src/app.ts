import { Hono } from "hono";
import { cors } from "hono/cors";
import { desktopAuth, handleAuth } from "./routes/desktop-auth";
import { sessionMiddleware } from "./middleware/session";
import mailboxes from "./routes/v1/mailboxes";
import remoteImages from "./routes/v1/remote-images";
import settings from "./routes/v1/settings";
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

app.route("/api/auth/desktop", desktopAuth);
app.all("/api/auth/*", (c) => handleAuth(c.req.raw));

app.use(
  "/v1/*",
  cors({
    origin: corsOrigin,
    credentials: true,
  }),
);
app.route("/v1/mailboxes", mailboxes);
app.route("/v1/remote-images", remoteImages);
app.route("/v1/settings", settings);

app.get("/health", (c) => c.json({ status: "ok" }));

app.get("/api/me", sessionMiddleware, (c) => {
  const session = c.get("session");

  if (!session) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  return c.json({ user: session.user });
});

export default app;
