import { hasCapability, MailError, providerToken, type Mailbox } from "./mail";
import { mailboxAddress, MailboxReconnectError, separateMailboxToken } from "./mailbox-oauth";
import { accountReference, diagnostic, scopeSummary } from "../lib/diagnostics";

type MailboxStatus = "connected" | "needs_reconnect" | "unavailable";

async function connectionDetails(row: Mailbox, headers: Headers): Promise<{ status: MailboxStatus; email: string | null }> {
  const email = row.mailboxEmail;
  if (!hasCapability(row, "read")) return { status: "needs_reconnect", email };
  const url = row.providerId === "google"
    ? "https://gmail.googleapis.com/gmail/v1/users/me/profile"
    : row.separateGrant ? "https://graph.microsoft.com/v1.0/me/mailFolders/inbox?$select=id"
    : "https://graph.microsoft.com/v1.0/me?$select=mail";
  const probe = (token: string) => fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(4000),
  });
  try {
    const token = await providerToken(row, headers);
    let response = await probe(token);
    if (response.status === 401 && row.separateGrant) {
      response = await probe(await separateMailboxToken(row, token));
    }
    if (response.status === 401 || response.status === 403) return { status: "needs_reconnect", email };
    if (!response.ok) return { status: "unavailable", email };
    if (email) {
      await response.body?.cancel();
      return { status: "connected", email };
    }
    const data = await response.json().catch(() => null);
    return {
      status: "connected",
      email: mailboxAddress(row.providerId === "google" ? data?.emailAddress : data?.mail),
    };
  } catch (error) {
    const reconnect = error instanceof MailboxReconnectError || (error instanceof MailError && error.status === 401);
    return { status: reconnect ? "needs_reconnect" : "unavailable", email };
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
  const { status, email } = await connectionDetails(row, headers);
  return { id: row.id, provider: row.providerId, email, status, connected: status === "connected", canRead, canModify, canSend };
}
