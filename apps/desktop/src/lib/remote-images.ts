const rasterTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp", "image/x-icon", "image/vnd.microsoft.icon"]);

export function remoteImageUrl(value: unknown): URL | undefined {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value.startsWith("//") ? `https:${value}` : value);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return url;
  } catch {
    // Relative and malformed URLs are not eligible.
  }
}

export async function fetchRemoteImage(proxyUrl: unknown, signal: AbortSignal): Promise<Blob | undefined> {
  const url = remoteImageUrl(proxyUrl);
  if (url?.protocol !== "https:" || typeof proxyUrl !== "string" || !/^https:\/\//i.test(proxyUrl)) return;
  const response = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" });
  if (!response.ok || !rasterTypes.has(response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "")) return;
  const blob = await response.blob();
  if (blob.size && rasterTypes.has(blob.type.split(";")[0].trim())) return blob;
}
