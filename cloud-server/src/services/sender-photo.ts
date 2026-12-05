import { senderBrandLogo } from "./bimi-logo";
import { parseMailboxAddress } from "./mail-address";

const graph = "https://graph.microsoft.com/v1.0";
const gmailMessage = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
const people = "https://people.googleapis.com/v1";
const maxPhotoBytes = 2 * 1024 * 1024;
const emailPattern = /^[^\s@/\\]+@[^\s@/\\]+$/;

type PeoplePhoto = {
  url?: unknown;
  default?: unknown;
  metadata?: { primary?: unknown };
};

type PeopleResult = {
  results?: {
    person?: {
      emailAddresses?: { value?: unknown }[];
      photos?: PeoplePhoto[];
    };
  }[];
};

async function authorizedFetch(url: string, token: string): Promise<Response> {
  return fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
}

async function readImageBody(response: Response): Promise<string | null> {
  if (!response.ok || !response.body) return null;
  const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (mime !== "image/jpeg" && mime !== "image/png" && mime !== "image/webp" && mime !== "image/gif") {
    await response.body.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxPhotoBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return size ? `data:${mime};base64,${Buffer.concat(chunks).toString("base64")}` : null;
}

async function readGraphPhoto(path: string, token: string): Promise<string | null> {
  return readImageBody(await authorizedFetch(`${graph}${path}`, token));
}

async function readPhotoUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    });
    return await readImageBody(response);
  } catch {
    return null;
  }
}

function isEmail(value: string): boolean {
  return value.length > 0 && value.length <= 254 && emailPattern.test(value);
}

function photoUrl(photos: PeoplePhoto[] | undefined): string | null {
  if (!photos?.length) return null;
  const ranked = [...photos].sort((a, b) => {
    const aScore = (a.metadata?.primary === true ? 2 : 0) + (a.default === true ? -1 : 1);
    const bScore = (b.metadata?.primary === true ? 2 : 0) + (b.default === true ? -1 : 1);
    return bScore - aScore;
  });
  for (const photo of ranked) {
    if (typeof photo.url !== "string" || !photo.url.startsWith("https://")) continue;
    if (photo.default === true) continue;
    try {
      const sized = new URL(photo.url);
      if (!sized.searchParams.has("sz")) sized.searchParams.set("sz", "48");
      return sized.toString();
    } catch {
      continue;
    }
  }
  return null;
}

function matchingContactPhoto(result: PeopleResult, address: string): string | null {
  const needle = address.toLowerCase();
  for (const entry of result.results ?? []) {
    const emails = entry.person?.emailAddresses ?? [];
    const matched = emails.some((email) => typeof email.value === "string" && email.value.toLowerCase() === needle);
    if (!matched) continue;
    return photoUrl(entry.person?.photos);
  }
  return null;
}

export async function microsoftSenderPhoto(token: string, messageId: string, brandLogo = senderBrandLogo): Promise<string | null> {
  try {
    const message = await authorizedFetch(`${graph}/me/messages/${encodeURIComponent(messageId)}?$select=from`, token);
    if (!message.ok) return null;
    const data = await message.json() as { from?: { emailAddress?: { address?: unknown } } };
    const address = data.from?.emailAddress?.address;
    if (typeof address !== "string" || !isEmail(address)) return null;

    // The stored scope can lag the token; let Graph decide whether contacts are accessible.
    try {
      const params = new URLSearchParams({
        "$filter": `emailAddresses/any(a:a/address eq '${address.replaceAll("'", "''")}')`,
        "$select": "id",
        "$top": "1",
      });
      const contacts = await authorizedFetch(`${graph}/me/contacts?${params}`, token);
      if (contacts.ok) {
        const result = await contacts.json() as { value?: { id?: unknown }[] };
        const id = result.value?.[0]?.id;
        if (typeof id === "string" && id.length > 0 && id !== "." && id !== "..") {
          const photo = await readGraphPhoto(`/me/contacts/${encodeURIComponent(id)}/photo/$value`, token);
          if (photo) return photo;
        }
      }
    } catch {
      // A contacts failure should not prevent a directory lookup.
    }
    try {
      const photo = await readGraphPhoto(`/users/${encodeURIComponent(address)}/photos/48x48/$value`, token);
      if (photo) return photo;
    } catch {
      // Directory access is optional.
    }
    return await brandLogo(address);
  } catch {
    // Missing photos, unsupported accounts, and transient Graph failures all
    // leave the reader's initials fallback usable.
    return null;
  }
}

export async function googleSenderPhoto(token: string, messageId: string, canReadContacts: boolean, brandLogo = senderBrandLogo): Promise<string | null> {
  try {
    const params = new URLSearchParams({ format: "metadata", metadataHeaders: "From" });
    const message = await authorizedFetch(`${gmailMessage}/${encodeURIComponent(messageId)}?${params}`, token);
    if (!message.ok) return null;
    const data = await message.json() as { payload?: { headers?: { name?: unknown; value?: unknown }[] } };
    const from = data.payload?.headers?.find((header) => typeof header.name === "string" && header.name.toLowerCase() === "from")?.value;
    if (typeof from !== "string") return null;
    const address = parseMailboxAddress(from).email;
    if (!address || !isEmail(address)) return null;

    const photo = canReadContacts ? await googleContactPhoto(token, address).catch(() => null) : null;
    return photo ?? await brandLogo(address);
  } catch {
    return null;
  }
}

async function googleContactPhoto(token: string, address: string): Promise<string | null> {
  // People search is prefix-based; the full address is the most precise query.
  const search = new URLSearchParams({
    query: address,
    readMask: "emailAddresses,photos",
    pageSize: "10",
  });
  const contacts = await authorizedFetch(`${people}/people:searchContacts?${search}`, token);
  if (!contacts.ok) return null;
  const url = matchingContactPhoto(await contacts.json() as PeopleResult, address);
  return url ? await readPhotoUrl(url) : null;
}
