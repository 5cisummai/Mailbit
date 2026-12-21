import type { Message } from "./types";

// Mirrors the server-side send validation (cloud-server `messages/send`).
export const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

export const maxRecipients = 25;
export const maxAddressLength = 254;
export const maxSubjectLength = 250;
export const maxBodyLength = 100_000;

export type ComposeDraft = { to: string; subject: string; body: string };
export type ComposeValidation = { ok: true; recipients: string[] } | { ok: false; message: string };

type QuotableMessage = Pick<Message, "sender" | "receivedAt" | "preview"> & Partial<Pick<Message, "body" | "html">>;
type ReplyAddressSource = Pick<Message, "sender"> & Partial<Pick<Message, "replyTo" | "senderEmail">>;

export function parseRecipients(value: string): string[] {
  return value
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function extractEmail(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const bracketed = trimmed.match(/<([^<>]*)>\s*$/);
  const candidate = (bracketed ? bracketed[1] : trimmed).trim();
  return emailPattern.test(candidate) ? candidate : null;
}

export type RecipientChip = { name?: string; email: string };

/** Parse one address token into a chip, or null if it isn’t a valid email. */
export function parseAddressToken(part: string): RecipientChip | null {
  const email = extractEmail(part);
  if (!email || /\s/.test(email)) return null;
  const bracketed = part.trim().match(/^(.*?)\s*<([^<>]*)>\s*$/);
  const name = bracketed?.[1]?.trim().replace(/^["']|["']$/g, "");
  if (name && name.toLowerCase() !== email.toLowerCase()) return { name, email };
  return { email };
}

/** Split a recipient field into confirmed chips plus an optional trailing draft fragment. */
export function splitRecipientValue(value: string): { chips: RecipientChip[]; draft: string } {
  const parts = parseRecipients(value);
  const chips: RecipientChip[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const chip = parseAddressToken(parts[index]);
    if (chip) {
      chips.push(chip);
      continue;
    }
    return { chips, draft: parts.slice(index).join(", ") };
  }
  // Keep a trailing separator’s empty draft out; unfinished text without a separator
  // is already captured as the last invalid part above.
  return { chips, draft: "" };
}

export function serializeRecipientChips(chips: readonly RecipientChip[], draft = ""): string {
  const confirmed = chips.map((chip) => (chip.name ? `${chip.name} <${chip.email}>` : chip.email));
  const trimmed = draft.trim();
  if (!trimmed) return confirmed.join(", ");
  return confirmed.length ? `${confirmed.join(", ")}, ${draft}` : draft;
}

export function replyAddress(message: ReplyAddressSource): string {
  const replyTo = message.replyTo?.[0];
  return (replyTo ? extractEmail(replyTo) : null)
    ?? (message.senderEmail ? extractEmail(message.senderEmail) : null)
    ?? extractEmail(message.sender)
    ?? "";
}

export function prefixedSubject(subject: string, kind: "reply" | "forward"): string {
  const trimmed = subject.trim();
  switch (kind) {
    case "reply":
      return /^re\s*:/i.test(trimmed) ? trimmed : `Re: ${trimmed}`.trim();
    case "forward":
      return /^(fwd?)\s*:/i.test(trimmed) ? trimmed : `Fwd: ${trimmed}`.trim();
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

function plainText(message: QuotableMessage, plainBody?: string) {
  return (plainBody ?? message.body ?? message.preview ?? "").replace(/\r\n?/g, "\n").replace(/\s+$/, "");
}

function formatDate(date: Date) {
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Quoted plain text for a reply: "On {date}, {sender} wrote:" followed by `> ` prefixed lines. */
export function quoteMessage(message: QuotableMessage, plainBody?: string): string {
  const date = formatDate(message.receivedAt);
  const intro = date ? `On ${date}, ${message.sender} wrote:` : `${message.sender} wrote:`;
  const quoted = plainText(message, plainBody)
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
  return `${intro}\n${quoted}`;
}

/** Forwarded message header plus the original body, unquoted. */
export function forwardMessageText(message: QuotableMessage & Partial<Pick<Message, "subject" | "to">>, plainBody?: string): string {
  const date = formatDate(message.receivedAt);
  const header = [
    "---------- Forwarded message ----------",
    `From: ${message.sender}`,
    date && `Date: ${date}`,
    message.subject && `Subject: ${message.subject}`,
    message.to?.length && `To: ${message.to.join(", ")}`,
  ].filter(Boolean);
  return `${header.join("\n")}\n\n${plainText(message, plainBody)}`;
}

export function buildReplyDraft(message: Message, plainBody?: string): ComposeDraft {
  return {
    to: replyAddress(message),
    subject: prefixedSubject(message.subject, "reply"),
    body: `\n\n${quoteMessage(message, plainBody)}`,
  };
}

export function buildForwardDraft(message: Message, plainBody?: string): ComposeDraft {
  return {
    to: "",
    subject: prefixedSubject(message.subject, "forward"),
    body: `\n\n${forwardMessageText(message, plainBody)}`,
  };
}

function hasControlCharacter(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function validateCompose({ to, subject, body }: ComposeDraft): ComposeValidation {
  const parts = parseRecipients(to);
  if (parts.length === 0) return { ok: false, message: "Add at least one recipient." };

  const recipients: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const email = extractEmail(part);
    if (!email || /\s/.test(email)) {
      return { ok: false, message: `“${part}” isn’t a valid email address. Separate recipients with commas.` };
    }
    if (email.length > maxAddressLength) {
      return { ok: false, message: `“${email}” is too long to be an email address.` };
    }
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    recipients.push(email);
  }
  if (recipients.length > maxRecipients) {
    return { ok: false, message: `You can send to at most ${maxRecipients} recipients.` };
  }
  if (subject.length > maxSubjectLength) {
    return { ok: false, message: `Subject must be ${maxSubjectLength} characters or fewer.` };
  }
  if (hasControlCharacter(subject)) {
    return { ok: false, message: "Subject can’t contain line breaks or control characters." };
  }
  if (body.length > maxBodyLength) {
    return { ok: false, message: `Message must be ${maxBodyLength.toLocaleString("en-US")} characters or fewer.` };
  }
  return { ok: true, recipients };
}
