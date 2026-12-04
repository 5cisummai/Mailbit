import { createHmac, randomBytes } from "node:crypto";

// This key is intentionally process-local: account references cannot be reversed
// or correlated across restarts, and are not usable as account identifiers.
const referenceKey = randomBytes(32);
const knownScopes = new Map([
  ["openid", "openid"],
  ["profile", "profile"],
  ["email", "email"],
  ["offline_access", "offline_access"],
  ["user.read", "User.Read"],
  ["contacts.read", "Contacts.Read"],
  ["contacts.readwrite", "Contacts.ReadWrite"],
  ["mail.read", "Mail.Read"],
  ["mail.readwrite", "Mail.ReadWrite"],
  ["mail.send", "Mail.Send"],
  ["https://www.googleapis.com/auth/gmail.readonly", "gmail.readonly"],
  ["https://www.googleapis.com/auth/gmail.modify", "gmail.modify"],
  ["https://www.googleapis.com/auth/gmail.send", "gmail.send"],
  ["https://mail.google.com/", "mail.google.com"],
  ["https://www.googleapis.com/auth/contacts.readonly", "contacts.readonly"],
  ["https://www.googleapis.com/auth/userinfo.email", "userinfo.email"],
  ["https://www.googleapis.com/auth/userinfo.profile", "userinfo.profile"],
]);

export function scopeSummary(scope: string | null | undefined) {
  const raw = (scope ?? "").split(/[ ,]+/).filter(Boolean);
  const known = new Set<string>();
  let unknownCount = 0;
  for (const value of raw) {
    const normalized = value.toLowerCase().replace(/^https:\/\/graph\.microsoft\.com\//, "");
    const label = knownScopes.get(normalized);
    if (label) known.add(label);
    else unknownCount++;
  }
  return { scopes: [...known].sort(), unknownScopeCount: unknownCount };
}

export function accountReference(id: string): string {
  return createHmac("sha256", referenceKey).update(id).digest("hex").slice(0, 12);
}

export function errorKind(error: unknown): "timeout" | "abort" | "other" {
  if (error instanceof Error && error.name === "TimeoutError") return "timeout";
  if (error instanceof Error && error.name === "AbortError") return "abort";
  return "other";
}

type DiagnosticValue = string | number | boolean | null | string[];

export function diagnostic(event: string, fields: Record<string, DiagnosticValue>) {
  if (process.env.MAILBIT_DIAGNOSTICS === "false") return;
  console.info(JSON.stringify({ component: "mailbit", event, ...fields }));
}
