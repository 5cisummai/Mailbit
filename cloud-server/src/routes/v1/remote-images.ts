import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { sessionMiddleware } from "../../middleware/session";
import type { AppEnv } from "../../types/context";

const remoteImages = new Hono<AppEnv>();

remoteImages.post("/sign", sessionMiddleware, bodyLimit({ maxSize: 512 * 1024 }), async (c) => {
  c.header("Cache-Control", "no-store");
  if (!c.get("session")) return c.json({ error: "Unauthorized" }, 401);
  const body: unknown = await c.req.json().catch(() => null);
  const urls = body && typeof body === "object" && "urls" in body ? body.urls : null;
  if (!Array.isArray(urls) || urls.length > 128 ||
      !urls.every((url) => typeof url === "string" && url.length <= 2048)) {
    return c.json({ error: "Invalid image URL batch" }, 400);
  }

  const secret = process.env.REMOTE_IMAGE_SECRET;
  const origin = URL.parse(process.env.REMOTE_IMAGE_PROXY_ORIGIN ?? "");
  if (!secret || secret.length < 32 || !origin || origin.protocol !== "https:" ||
      origin.username || origin.password || origin.href !== `${origin.origin}/`) {
    return c.json({ error: "Remote images unavailable" }, 503);
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expires = String(Math.floor(Date.now() / 1000) + 60);
  const eligible = [...new Set<string>(urls)].flatMap((url) => {
    const target = URL.parse(url);
    if (!target || target.protocol !== "https:" || target.port || target.username || target.password ||
        !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*\.?$/.test(target.hostname) ||
        target.hostname.replace(/\.$/, "") === origin.hostname.replace(/\.$/, "")) return [];
    target.hash = "";
    if (target.href.length > 2048) return [];
    return [{ url, target: target.href }];
  });
  const images = await Promise.all(eligible.map(async ({ url, target }) => {
    const proxy = new URL("/image", origin);
    const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`mailbit-image-v1\n${expires}\n${target}`));
    proxy.search = new URLSearchParams({ url: target, expires, sig: Buffer.from(signature).toString("hex") }).toString();
    return { url, proxyUrl: proxy.href };
  }));
  return c.json({ images });
});

export default remoteImages;
