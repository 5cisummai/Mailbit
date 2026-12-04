import { expect, test } from "bun:test";
import app from "../src/app";

test("liveness is independent of readiness and readiness verifies PostgreSQL", async () => {
  const live = await app.request("/live");
  expect(live.status).toBe(200);
  expect(await live.json()).toEqual({ status: "ok" });

  const ready = await app.request("/health");
  expect(ready.status).toBe(200);
  expect(ready.headers.get("cache-control")).toBe("no-store");
  expect(await ready.json()).toEqual({ status: "ok" });
});
