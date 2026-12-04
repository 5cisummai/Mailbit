import { expect, test } from "bun:test";
import { Hono } from "hono";
import { clientIP, createRateLimit } from "../src/middleware/rate-limit";
import type { AppEnv } from "../src/types/context";

test("sign-in creation has its own budget and recovers after refill", async () => {
  let now = 0;
  const app = new Hono<AppEnv>();
  app.use("*", createRateLimit(() => now));
  app.all("*", (c) => c.text("ok"));
  const request = (path: string, ip = "192.0.2.1", method = "POST") =>
    app.request(path, { method }, { clientIP: ip });
  const create = "/api/auth/desktop/create";
  for (let i = 0; i < 5; i++) expect((await request(create)).status).toBe(200);
  const blocked = await request(create);
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get("Retry-After")).toBe("6");
  expect((await request("/api/auth/desktop/poll/same-flow")).status).toBe(200);
  expect((await request(create, "192.0.2.2")).status).toBe(200);
  now += 6000;
  expect((await request(create)).status).toBe(200);
});

test("general traffic is throttled while probes and preflights still pass", async () => {
  const app = new Hono<AppEnv>();
  app.use("*", createRateLimit(() => 0));
  app.all("*", (c) => c.text("ok"));
  for (let i = 0; i < 120; i++) await app.request("/v1/mailboxes");
  expect((await app.request("/v1/mailboxes")).status).toBe(429);
  expect((await app.request("/v1/settings")).status).toBe(429);
  expect((await app.request("/health")).status).toBe(200);
  expect((await app.request("/live")).status).toBe(200);
  expect((await app.request("/v1/mailboxes", { method: "OPTIONS" })).status).toBe(200);
});

test("desktop sign-in creation has a process-wide burst limit", async () => {
  const app = new Hono<AppEnv>();
  app.use("*", createRateLimit(() => 0));
  app.all("*", (c) => c.text("ok"));

  for (let i = 1; i <= 21; i++) {
    const response = await app.request("/api/auth/desktop/create", { method: "POST" }, {
      clientIP: `192.0.2.${i}`,
    });
    expect(response.status).toBe(i <= 20 ? 200 : 429);
  }
});

test("only a configured proxy can supply a single valid client address", () => {
  const trusted = new Set(["192.0.2.8"]);
  expect(clientIP("192.0.2.1", "203.0.113.1", trusted)).toBe("192.0.2.1");
  expect(clientIP("192.0.2.8", "203.0.113.1, 203.0.113.2", trusted)).toBe("192.0.2.8");
  expect(clientIP("192.0.2.8", "203.0.113.1", trusted)).toBe("203.0.113.1");
});

test("the API applies the limiter with a transport identity and keeps CORS on 429", async () => {
  const { default: app } = await import("../src/app");
  const origin = "http://localhost:1420";
  const send = () => app.request("/api/auth/desktop/create", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: "{}",
  }, { clientIP: "192.0.2.99" });
  for (let i = 0; i < 5; i++) expect((await send()).status).toBe(400);
  const blocked = await send();
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get("Access-Control-Allow-Origin")).toBe(origin);
});
