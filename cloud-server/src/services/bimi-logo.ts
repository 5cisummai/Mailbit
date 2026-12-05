import { Resolver } from "node:dns/promises";
import { request } from "node:https";
import { BlockList } from "node:net";
import { Resvg } from "@resvg/resvg-js";

const resolver = new Resolver({ timeout: 1500, tries: 1 });
const privateAddresses = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) privateAddresses.addSubnet(network, bits);

const hostnamePattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const cache = new Map<string, { expires: number; photo: Promise<string | null> }>();

export function bimiLogoUrl(records: string[][]): URL | null {
  const candidates = records.map((chunks) => chunks.join("")).filter((record) => /^v=BIMI1\s*;/i.test(record));
  if (candidates.length !== 1) return null;
  const locations = candidates[0].split(";").map((part) => part.trim()).filter((part) => /^l\s*=/i.test(part));
  if (locations.length !== 1) return null;
  try {
    const url = new URL(locations[0].slice(locations[0].indexOf("=") + 1).trim());
    if (url.protocol === "https:" && !url.username && !url.password && !url.port && hostnamePattern.test(url.hostname)) return url;
  } catch {
    // Missing or malformed logo locations are normal.
  }
  return null;
}

async function downloadSvg(url: URL): Promise<Buffer | null> {
  const addresses = await resolver.resolve4(url.hostname);
  const address = addresses.find((ip) => !privateAddresses.check(ip));
  if (!address) return null;
  return new Promise((resolve) => {
    // Connect to the checked IP, but retain the logo hostname for TLS and Host.
    const req = request({
      hostname: address,
      servername: url.hostname,
      path: url.pathname + url.search,
      headers: { Host: url.hostname, Accept: "image/svg+xml" },
      agent: false,
      signal: AbortSignal.timeout(3000),
    }, (response) => {
      if (response.statusCode !== 200 || response.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "image/svg+xml") {
        response.destroy();
        resolve(null);
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > 64 * 1024) {
          response.destroy();
          resolve(null);
        } else chunks.push(chunk);
      });
      response.on("error", () => resolve(null));
      response.on("end", () => resolve(Buffer.concat(chunks)));
    });
    req.on("error", () => resolve(null));
    req.end();
  });
}

async function loadLogo(domain: string): Promise<string | null> {
  try {
    const url = bimiLogoUrl(await resolver.resolveTxt(`default._bimi.${domain}`));
    const svg = url && await downloadSvg(url);
    if (!svg?.length) return null;
    // Reject embedded content and external references before rasterizing.
    const markup = svg.toString()
      .replace(/^\s*<\?xml\s+[^?]*\?>/i, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<metadata(?:\s[^>]*)?>[\s\S]*?<\/metadata\s*>/gi, "");
    if (/<!|<\?|&|\b(?:href|src)\s*=|\burl\s*\((?!\s*#[\w.-]+\s*\))/i.test(markup)) return null;
    const source = new Resvg(markup, { font: { loadSystemFonts: false }, fitTo: { mode: "width", value: 48 } });
    if (source.width <= 0 || source.height <= 0 || source.height > source.width * 4) return null;
    return `data:image/png;base64,${source.render().asPng().toString("base64")}`;
  } catch {
    return null;
  }
}

// Decorative only: the From domain is not proof of sender authentication.
export function senderBrandLogo(address: string): Promise<string | null> {
  const domain = address.slice(address.lastIndexOf("@") + 1).toLowerCase();
  if (!hostnamePattern.test(domain) || domain.length > 239) return Promise.resolve(null);
  const cached = cache.get(domain);
  if (cached && cached.expires > Date.now()) return cached.photo;
  cache.delete(domain);
  if (cache.size >= 512) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  const photo = loadLogo(domain);
  const entry = { expires: Infinity, photo };
  cache.set(domain, entry);
  // A slow DNS or logo host should not hide the avatar for as long as a hit.
  void photo.then((result) => {
    entry.expires = Date.now() + (result ? 15 * 60_000 : 15_000);
  });
  return photo;
}
