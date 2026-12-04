interface Env {
  REMOTE_IMAGE_SECRET?: string;
  REMOTE_IMAGE_CORS_ORIGINS?: string;
}

type FetchUpstream = (target: URL, signal: AbortSignal) => Promise<Response>;

const maxBytes = 5 * 1024 * 1024;
const encoder = new TextEncoder();
const csv = (value?: string) => (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);

function rasterType(bytes: Uint8Array): string | undefined {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (["GIF87a", "GIF89a"].includes(ascii(0, 6))) return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 8) === "ftyp" && ["avif", "avis"].includes(ascii(8, 12))) return "image/avif";
  if (ascii(0, 2) === "BM" && bytes.length >= 26) return "image/bmp";
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0 &&
      bytes.length >= 22 && (bytes[4] || bytes[5])) return "image/x-icon";
}

export function fetchUpstream(target: URL, signal: AbortSignal): Promise<Response> {
  return fetch(target, {
    method: "GET",
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal,
    headers: { Accept: "image/*" },
  });
}

async function fetchImage(
  target: URL,
  signal: AbortSignal,
  headers: Headers,
  fetchImageUpstream: FetchUpstream,
): Promise<Response> {
  const upstream = await fetchImageUpstream(target, signal);
  if (signal.aborted) {
    void upstream.body?.cancel().catch(() => {});
    signal.throwIfAborted();
  }
  const declared = upstream.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  const length = upstream.headers.get("content-length");
  if (upstream.status !== 200 || !upstream.body || !declared?.startsWith("image/") ||
      (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes))) {
    void upstream.body?.cancel().catch(() => {});
    return new Response(null, { status: 502, headers });
  }
  const reader = upstream.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > maxBytes - size) return new Response(null, { status: 502, headers });
      bytes.set(value, size);
      size += value.byteLength;
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
  const image = bytes.subarray(0, size);
  const actual = rasterType(image);
  if (!actual || (actual !== declared && !(actual === "image/x-icon" && declared === "image/vnd.microsoft.icon"))) {
    return new Response(null, { status: 502, headers });
  }
  headers.set("Content-Type", actual);
  return new Response(image, { headers });
}

export function createImageHandler(fetchImageUpstream: FetchUpstream = fetchUpstream, timeoutMs = 5000) {
  return async (request: Request, env: Env): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({ status: "ok" });
    }
    const headers = new Headers({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      Vary: "Origin",
    });
    const fail = (status: number) => new Response(null, { status, headers });
    if (url.pathname !== "/image") return fail(404);
    if (request.method !== "GET") return fail(405);
    const origin = request.headers.get("Origin");
    if (origin !== null) {
      if (!/^(?:https?:\/\/|tauri:\/\/)[^/?#]+$/.test(origin) ||
          !csv(env.REMOTE_IMAGE_CORS_ORIGINS).includes(origin)) return fail(403);
      headers.set("Access-Control-Allow-Origin", origin);
    }

    const secret = env.REMOTE_IMAGE_SECRET;
    if (!secret || secret.length < 32) return fail(503);
    const raw = url.searchParams.get("url");
    const expires = url.searchParams.get("expires") ?? "";
    const sig = url.searchParams.get("sig") ?? "";
    const now = Math.floor(Date.now() / 1000);
    if (!raw || raw.length > 2048 || !/^\d{10}$/.test(expires) ||
        Number(expires) <= now || Number(expires) > now + 65 || !/^[0-9a-f]{64}$/.test(sig)) return fail(403);
    const target = URL.parse(raw);
    if (!target || target.href !== raw || target.hash || target.protocol !== "https:" ||
        target.port || target.username || target.password ||
        !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*\.?$/.test(target.hostname) ||
        target.hostname.replace(/\.$/, "") === url.hostname.replace(/\.$/, "")) return fail(403);

    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const signature = Uint8Array.from(sig.match(/../g)!, (byte) => Number.parseInt(byte, 16));
    if (!await crypto.subtle.verify("HMAC", key, signature, encoder.encode(`mailbit-image-v1\n${expires}\n${raw}`))) return fail(403);

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        fetchImage(target, controller.signal, headers, fetchImageUpstream),
        new Promise<Response>((resolve) => {
          timer = setTimeout(() => {
            resolve(fail(504));
            controller.abort();
          }, timeoutMs);
        }),
      ]);
    } catch {
      return fail(502);
    } finally {
      clearTimeout(timer);
    }
  };
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return createImageHandler()(request, env);
  },
};
