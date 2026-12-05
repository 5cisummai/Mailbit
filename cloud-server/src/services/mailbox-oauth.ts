import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { account, session, user } from "../db/auth-schema";
import { db } from "../db/client";
import { auth } from "../lib/auth";

export type Provider = "google" | "microsoft";
type Account = typeof account.$inferSelect;
export type Mailbox = Account & { providerId: Provider; separateGrant?: boolean };

export function asMailbox(row: Account | undefined): Mailbox | null {
  if (row?.providerId === "google" || row?.providerId === "microsoft") return row as Mailbox;
  if (row?.providerId === "mailbox-google" || row?.providerId === "mailbox-microsoft") {
    return { ...row, providerId: row.providerId === "mailbox-google" ? "google" : "microsoft", separateGrant: true };
  }
  return null;
}

export function mailboxAddress(value: unknown) {
  return typeof value === "string" && value.trim().length <= 254 &&
    /^[^\s@<>\x00-\x1f\x7f]+@[^\s@<>\x00-\x1f\x7f]+$/.test(value.trim())
    ? value.trim() : null;
}

export class MailboxReconnectError extends Error {}
export class MailboxConnectionError extends Error {}

function liveSession(sessionId: string, userId: string) {
  return and(eq(session.id, sessionId), eq(session.userId, userId), gt(session.expiresAt, sql`now()`));
}

export async function mailboxSessionLive(sessionId: string, userId: string) {
  const [row] = await db.select({ id: session.id }).from(session).where(liveSession(sessionId, userId));
  return !!row;
}

const scopes: Record<Provider, string[]> = {
  google: [
    "https://www.googleapis.com/auth/gmail.modify",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/contacts.readonly",
  ],
  microsoft: ["offline_access", "Mail.ReadWrite", "Mail.Send", "Contacts.Read", "MailboxSettings.Read"],
};

export function isMailboxGrant(row: Pick<Account, "providerId" | "mailboxEmail" | "scope">) {
  return row.providerId.startsWith("mailbox-") || !!row.mailboxEmail ||
    /gmail\.(?:modify|readonly|send)|mail\.google\.com|mail\.(?:read|send)/i.test(row.scope ?? "");
}

async function providerContext(id: Provider) {
  const context = await auth.$context;
  const provider = context.socialProviders.find((candidate) => candidate.id === id);
  if (!provider) throw new MailboxConnectionError("This provider is unavailable.");
  return { provider, key: context.secretConfig };
}

export async function mailboxAuthorizationURL(id: Provider, redirectURI: string, state: string, codeVerifier: string, loginHint?: string) {
  const { provider } = await providerContext(id);
  const url = await provider.createAuthorizationURL({ state, codeVerifier, redirectURI, scopes: scopes[id], loginHint });
  if (id === "google") {
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "select_account consent");
  }
  return url;
}

export async function exchangeMailboxAuthorization(id: Provider, redirectURI: string, code: string, codeVerifier: string) {
  const { provider, key } = await providerContext(id);
  const tokens = await provider.validateAuthorizationCode({ code, codeVerifier, redirectURI });
  if (!tokens?.accessToken || !tokens.scopes?.length) throw new MailboxConnectionError("The provider did not report granted permissions.");
  const profileUrl = id === "google"
    ? "https://openidconnect.googleapis.com/v1/userinfo"
    : "https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName";
  const response = await fetch(profileUrl, {
    headers: { Authorization: `Bearer ${tokens.accessToken}` },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new MailboxConnectionError("Could not verify the mailbox account.");
  const profile = await response.json();
  const subject = id === "google" ? profile?.sub : profile?.id;
  const email = id === "google" ? mailboxAddress(profile?.email) :
    mailboxAddress(profile?.mail) ?? mailboxAddress(profile?.userPrincipalName);
  if (typeof subject !== "string" || !subject || subject.length > 512 || !email) {
    throw new MailboxConnectionError("Could not verify the mailbox account.");
  }
  return {
    subject,
    email,
    accessToken: await symmetricEncrypt({ key, data: tokens.accessToken }),
    refreshToken: tokens.refreshToken ? await symmetricEncrypt({ key, data: tokens.refreshToken }) : undefined,
    accessTokenExpiresAt: tokens.accessTokenExpiresAt ?? new Date(),
    refreshTokenExpiresAt: tokens.refreshTokenExpiresAt,
    scope: tokens.scopes.join(","),
  };
}

export async function saveMailboxGrant(
  userId: string, id: Provider, grant: Awaited<ReturnType<typeof exchangeMailboxAuthorization>>,
  binding: { sessionId: string; reconnectId?: string; isCurrent: () => boolean },
) {
  const providerId = `mailbox-${id}`;
  return db.transaction(async (tx) => {
    // Serialize competing connections even before the first account row exists.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${providerId + ":" + grant.subject}, 0))`);
    // Account deletion takes the user lock before locking its sessions.
    const [owner] = await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("key share");
    if (!owner) throw new MailboxConnectionError("Your Mailbit account is no longer available.");
    const [live] = await tx.select({ id: session.id }).from(session).where(liveSession(binding.sessionId, userId)).for("share");
    if (!live || !binding.isCurrent()) throw new MailboxConnectionError("Your Mailbit session changed or the connection expired. Try again.");
    const matches = await tx.select().from(account)
      .where(and(eq(account.accountId, grant.subject), inArray(account.providerId, [providerId, id]))).for("update");
    if (matches.some((row) => row.userId !== userId && isMailboxGrant(row))) {
      throw new MailboxConnectionError("This mailbox is already linked to another Mailbit account.");
    }
    const owned = matches.filter((row) => row.userId === userId);
    const existing = binding.reconnectId ? owned.find((row) => row.id === binding.reconnectId) :
      owned.find((row) => row.providerId === providerId) ?? owned.find(isMailboxGrant);
    if (binding.reconnectId && !existing) throw new MailboxConnectionError("Choose the same mailbox account when reconnecting.");
    const data = {
      mailboxEmail: grant.email,
      accessToken: grant.accessToken,
      refreshToken: grant.refreshToken ?? existing?.refreshToken ?? null,
      accessTokenExpiresAt: grant.accessTokenExpiresAt,
      refreshTokenExpiresAt: grant.refreshToken ? grant.refreshTokenExpiresAt ?? null : existing?.refreshTokenExpiresAt,
      scope: grant.scope,
    };
    if (existing) {
      await tx.update(account).set(data).where(eq(account.id, existing.id));
      return existing.id;
    }
    const mailboxId = crypto.randomUUID();
    await tx.insert(account).values({ ...data, id: mailboxId, accountId: grant.subject, providerId, userId });
    return mailboxId;
  });
}

export async function separateMailboxToken(mailbox: Mailbox, rejectedToken?: string) {
  const { provider, key } = await providerContext(mailbox.providerId);
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(account).where(and(
      eq(account.id, mailbox.id), eq(account.userId, mailbox.userId), eq(account.providerId, `mailbox-${mailbox.providerId}`),
    )).for("update");
    if (!row) throw new MailboxReconnectError();
    const now = Date.now();
    if (row.accessToken && row.accessTokenExpiresAt && row.accessTokenExpiresAt.getTime() > now + 30_000) {
      const token = await symmetricDecrypt({ key, data: row.accessToken });
      if (token !== rejectedToken) return token;
    }
    if (!row.refreshToken || (row.refreshTokenExpiresAt && row.refreshTokenExpiresAt.getTime() <= now) || !provider.refreshAccessToken) {
      throw new MailboxReconnectError();
    }
    const refreshToken = await symmetricDecrypt({ key, data: row.refreshToken });
    let tokens;
    try {
      tokens = await provider.refreshAccessToken(refreshToken);
    } catch (error) {
      const failure = error as { message?: string; error?: string; errorCode?: string; body?: { error?: string } } | null;
      if (/invalid_grant|interaction_required/i.test([failure?.message, failure?.error, failure?.errorCode, failure?.body?.error].join(" "))) {
        throw new MailboxReconnectError();
      }
      throw error;
    }
    if (!tokens.accessToken) throw new MailboxReconnectError();
    await tx.update(account).set({
      accessToken: await symmetricEncrypt({ key, data: tokens.accessToken }),
      accessTokenExpiresAt: tokens.accessTokenExpiresAt ?? new Date(),
      refreshToken: tokens.refreshToken ? await symmetricEncrypt({ key, data: tokens.refreshToken }) : row.refreshToken,
      refreshTokenExpiresAt: tokens.refreshTokenExpiresAt ?? row.refreshTokenExpiresAt,
    }).where(eq(account.id, row.id));
    return tokens.accessToken;
  });
}
