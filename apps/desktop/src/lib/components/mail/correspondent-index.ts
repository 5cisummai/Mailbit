import { extractEmail, parseRecipients } from "./compose";
import type { Message } from "./types";

export type Correspondent = {
  name?: string;
  email: string;
  count: number;
  lastAt: number;
};

function displayName(raw: string, email: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const bracketed = trimmed.match(/^(.*?)\s*<([^<>]*)>\s*$/);
  const name = (bracketed ? bracketed[1] : trimmed).trim().replace(/^["']|["']$/g, "");
  if (!name || name.toLowerCase() === email.toLowerCase()) return undefined;
  return name;
}

function addAddress(
  map: Map<string, Correspondent>,
  raw: string | null | undefined,
  receivedAt: Date,
  exclude: Set<string>,
) {
  if (!raw?.trim()) return;
  for (const part of parseRecipients(raw)) {
    const email = extractEmail(part);
    if (!email) continue;
    const key = email.toLowerCase();
    if (exclude.has(key)) continue;
    const name = displayName(part, email);
    const previous = map.get(key);
    const at = receivedAt.getTime();
    if (!previous) {
      map.set(key, { email, ...(name ? { name } : {}), count: 1, lastAt: at });
      continue;
    }
    previous.count += 1;
    if (at >= previous.lastAt) {
      previous.lastAt = at;
      if (name) previous.name = name;
    } else if (!previous.name && name) {
      previous.name = name;
    }
  }
}

/** Build ranked people suggestions from messages already loaded in the client. */
export function buildCorrespondentIndex(
  messages: readonly Message[],
  excludeEmails: readonly string[] = [],
): Correspondent[] {
  const exclude = new Set(
    excludeEmails.map((email) => extractEmail(email)?.toLowerCase()).filter((email): email is string => Boolean(email)),
  );
  const map = new Map<string, Correspondent>();

  for (const message of messages) {
    const at = message.receivedAt;
    const senderRaw = message.senderEmail
      ? (extractEmail(message.sender) ? message.sender : `${message.sender} <${message.senderEmail}>`)
      : message.sender;
    addAddress(map, senderRaw, at, exclude);
    for (const value of message.replyTo ?? []) addAddress(map, value, at, exclude);
    for (const value of message.to ?? []) addAddress(map, value, at, exclude);
    for (const value of message.cc ?? []) addAddress(map, value, at, exclude);
  }

  return [...map.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt || a.email.localeCompare(b.email));
}

export function filterCorrespondents(
  correspondents: readonly Correspondent[],
  query: string,
  excludeEmails: readonly string[] = [],
  limit = 8,
): Correspondent[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const exclude = new Set(excludeEmails.map((email) => email.toLowerCase()));
  const matches: Correspondent[] = [];
  for (const person of correspondents) {
    if (exclude.has(person.email.toLowerCase())) continue;
    const haystack = `${person.name ?? ""} ${person.email}`.toLowerCase();
    if (!haystack.includes(needle)) continue;
    matches.push(person);
    if (matches.length >= limit) break;
  }
  return matches;
}
