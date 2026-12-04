import assert from "node:assert/strict";
import { test } from "node:test";
import { createImageHandler, fetchUpstream } from "./index.ts";

test("upstream fetch rejects redirects and omits credentials", async (t) => {
  const mockFetch = t.mock.method(globalThis, "fetch", async () => new Response("ok"));
  const target = new URL("https://images.example.test/logo.png");
  const signal = new AbortController().signal;
  await fetchUpstream(target, signal);
  const [url, options] = mockFetch.mock.calls[0].arguments;
  assert.equal(url.href, target.href);
  assert.equal(options.method, "GET");
  assert.equal(options.redirect, "error");
  assert.equal(options.credentials, "omit");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.equal(options.cache, "no-store");
  assert.equal(options.signal, signal);
});

test("handler fetches a public raster through the injected upstream", async () => {
  const env = {
    REMOTE_IMAGE_SECRET: "test-secret-with-more-than-32-characters",
    REMOTE_IMAGE_CORS_ORIGINS: "http://localhost:1420",
  };
  const handleImage = createImageHandler(async (target) => {
    assert.equal(target.href, "https://images.example.test/logo.png");
    return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), {
      headers: { "content-type": "image/png" },
    });
  });
  const expires = String(Math.floor(Date.now() / 1000) + 60);
  const payload = `mailbit-image-v1\n${expires}\nhttps://images.example.test/logo.png`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.REMOTE_IMAGE_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  const sig = Buffer.from(signature).toString("hex");
  const url = `https://proxy.example.test/image?url=${encodeURIComponent("https://images.example.test/logo.png")}&expires=${expires}&sig=${sig}`;
  const response = await handleImage(new Request(url, { headers: { Origin: env.REMOTE_IMAGE_CORS_ORIGINS } }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.equal(response.headers.get("access-control-allow-origin"), env.REMOTE_IMAGE_CORS_ORIGINS);
});
