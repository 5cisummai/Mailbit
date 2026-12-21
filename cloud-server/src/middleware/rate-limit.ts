import { isIP } from "node:net";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../types/context";

const minute = 60_000;

function normalizeIP(address: string) {
  if (address.startsWith("::ffff:") && isIP(address.slice(7)) === 4) return address.slice(7);
  return isIP(address) === 6 ? new URL(`http://[${address}]`).hostname.slice(1, -1) : address;
}

export function clientIP(peer: string, forwarded: string | undefined, trusted: ReadonlySet<string>) {
  return trusted.has(peer) && forwarded && isIP(forwarded) ? normalizeIP(forwarded) : normalizeIP(peer);
}

type Bucket = { remaining: number; updated: number };

export function createRateLimit(now = () => performance.now()) {
  const buckets = new Map<string, Bucket>();
  const maxBuckets = 20_000;
  let nextSweep = 0;

  function consume(key: string, perMinute: number, burst: number, time: number) {
    let bucket = buckets.get(key);
    if (!bucket) {
      if (buckets.size >= maxBuckets) return 60;
      bucket = { remaining: burst, updated: time };
      buckets.set(key, bucket);
    }
    bucket.remaining = Math.min(burst, bucket.remaining + (time - bucket.updated) * perMinute / minute);
    bucket.updated = time;
    if (bucket.remaining < 1) return Math.ceil((1 - bucket.remaining) * 60 / perMinute);
    bucket.remaining--;
    return 0;
  }

  return createMiddleware<AppEnv>(async (c, next) => {
    if (c.req.method === "OPTIONS" || c.req.path === "/health" || c.req.path === "/live") return next();

    // Bun supplies the network identity. In-process app.request calls share one bucket.
    const ip = c.env?.clientIP ?? "unknown";
    const time = now();
    if (time >= nextSweep) {
      for (const [key, bucket] of buckets) {
        if (time - bucket.updated >= minute) buckets.delete(key);
      }
      nextSweep = time + minute;
    }

    const path = c.req.path;
    let retry = consume(`api:${ip}`, 600, 120, time);
    if (!retry && path === "/api/auth/desktop/create" && c.req.method === "POST") {
      retry = consume(`create:${ip}`, 10, 5, time) || consume("create:global", 60, 20, time);
    } else if (!retry && path.startsWith("/api/auth/desktop/poll/")) {
      retry = consume(`poll:${ip}`, 120, 20, time);
    } else if (!retry && path.startsWith("/api/auth/") && c.req.method === "POST") {
      retry = consume(`auth:${ip}`, 30, 10, time);
    } else if (!retry && path.endsWith("/categorization/propose") && c.req.method === "POST") {
      retry = consume(`proposal:${ip}`, 12, 4, time);
    }
    if (!retry && path === "/v1/agent/chat" && c.req.method === "POST") {
      retry = consume(`agent:${ip}`, 12, 4, time);
    }
    if (!retry) return next();

    c.header("Retry-After", String(retry));
    c.header("Cache-Control", "no-store");
    return c.json({ message: "Too many requests. Try again shortly." }, 429);
  });
}
