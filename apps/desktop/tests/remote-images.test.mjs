import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchRemoteImage, remoteImageUrl } from "../src/lib/remote-images.ts";

test("only absolute HTTP(S) image sources are eligible", () => {
  assert.equal(remoteImageUrl("//images.example/pixel")?.href, "https://images.example/pixel");
  assert.equal(remoteImageUrl("http://images.example/pixel")?.href, "http://images.example/pixel");
  for (const value of ["/pixel", "cid:logo", "blob:opaque", "data:image/png;base64,abc", "https://user@images.example/pixel"]) {
    assert.equal(remoteImageUrl(value), undefined);
  }
});

test("proxy requests omit credentials and referrers, disallow redirects, and accept only raster MIME types", async (t) => {
  const signal = new AbortController().signal;
  const mockFetch = t.mock.method(globalThis, "fetch", async () =>
    new Response("bytes", { headers: { "content-type": "image/png" } }));
  assert.equal((await fetchRemoteImage("https://proxy.example/signed", signal))?.type, "image/png");
  const [url, options] = mockFetch.mock.calls[0].arguments;
  assert.equal(url.href, "https://proxy.example/signed");
  assert.deepEqual(options, { signal, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" });
  assert.equal(await fetchRemoteImage("http://proxy.example/signed", signal), undefined);
  assert.equal(mockFetch.mock.callCount(), 1);
  mockFetch.mock.mockImplementation(async () =>
    new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } }));
  assert.equal(await fetchRemoteImage("https://proxy.example/signed", signal), undefined);
});
