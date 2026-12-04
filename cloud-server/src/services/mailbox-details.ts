import { hasCapability, hasReadAccess, providerToken, type Mailbox } from "./mail";
import { accountReference, diagnostic, scopeSummary } from "../lib/diagnostics";

function address(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length <= 254 && /^[^\s@<>\x00-\x1f\x7f]+@[^\s@<>\x00-\x1f\x7f]+$/.test(trimmed) ? trimmed : null;
}

async function providerAddress(row: Mailbox, headers: Headers): Promise<string | null> {
  if (!hasReadAccess(row)) return null;
  try {
    const token = await providerToken(row, headers);
    const url = row.providerId === "google"
      ? "https://gmail.googleapis.com/gmail/v1/users/me/profile"
      : "https://graph.microsoft.com/v1.0/me?$select=mail";
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const profile: unknown = await response.json();
    if (!profile || typeof profile !== "object") return null;
    const data = profile as Record<string, unknown>;
    return address(row.providerId === "google" ? data.emailAddress : data.mail);
  } catch {
    // A provider outage or expired grant must not hide the rest of the accounts.
    return null;
  }
}

export async function mailboxDetails(row: Mailbox, headers: Headers) {
  const canRead = hasCapability(row, "read");
  const canModify = hasCapability(row, "modify");
  const canSend = hasCapability(row, "send");
  diagnostic("mailbox.capabilities", {
    provider: row.providerId,
    account: accountReference(row.id),
    ...scopeSummary(row.scope),
    canRead,
    canModify,
    canSend,
  });
  return {
    id: row.id,
    provider: row.providerId,
    email: await providerAddress(row, headers),
    // These are based on stored OAuth scopes, not a live connection check.
    connected: hasReadAccess(row),
    canRead,
    canModify,
    canSend,
  };
}
