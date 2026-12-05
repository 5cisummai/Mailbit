import { serve } from "bun";
import app from "./app";
import { startCategorizationWorker } from "./categorization-worker";
import { clientIP } from "./middleware/rate-limit";

const port = Number(process.env.PORT ?? 3000);

const trustedProxies = new Set(
  (process.env.RATE_LIMIT_TRUSTED_PROXIES ?? "").split(",").map((ip) => ip.trim()).filter(Boolean),
);

console.log(`API listening on http://localhost:${port}`);

serve({
  fetch(request, server) {
    const peer = server.requestIP(request)?.address;
    return app.fetch(request, {
      clientIP: peer ? clientIP(peer, request.headers.get("X-Real-IP") ?? undefined, trustedProxies) : "unknown",
    });
  },
  port,
});

startCategorizationWorker();
