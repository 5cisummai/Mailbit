import { invoke, isTauri } from "@tauri-apps/api/core";
import { ClientCache } from "./client-cache";
import { openUrl } from "@tauri-apps/plugin-opener";

export const apiUrl = (import.meta.env.VITE_API_URL || "http://localhost:3000").replace(/\/$/, "");
export const apiOrigin = new URL(apiUrl).origin;
const tokenKey = "mailbit.session";

let nativeToken: string | null = null;

function credentials(action: "read" | "save" | "delete", token?: string) {
  return invoke<string | null>("session_credentials", { action, account: apiUrl, token }).catch(() => {
    throw new Error("Mailbit needs access to your device’s credential store. Unlock or enable it and try again.");
  });
}

function clearLegacySession() {
  localStorage.removeItem(tokenKey);
  sessionStorage.removeItem(tokenKey);
}

export async function initializeSession() {
  if (!isTauri()) return;
  nativeToken = null;
  const saved = await credentials("read");
  const legacy = localStorage.getItem(tokenKey) ?? sessionStorage.getItem(tokenKey);
  if (!saved && legacy) await saveNativeSession(legacy);
  else nativeToken = saved;
  clearLegacySession();
}

async function saveNativeSession(token: string) {
  await credentials("save", token);
  nativeToken = token;
}

async function saveSession(token: string) {
  if (isTauri()) {
    await saveNativeSession(token);
    clearLegacySession();
  } else {
    localStorage.setItem(tokenKey, token);
  }
  sessionCache();
  window.dispatchEvent(new Event("mailbit-session-change"));
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const minute = 60_000;
let cache = new ClientCache();
let cacheToken: string | null = null;
const attachmentBytes = new ClientCache((key, value) => 2 * key.length + (value as Blob).size, 8 * 1024 * 1024);
let attachmentLifetime = new AbortController();

function clearAttachmentBytes() {
  attachmentLifetime.abort();
  attachmentLifetime = new AbortController();
  attachmentBytes.invalidate(() => true);
}

function sessionCache(token = getSessionToken()) {
  if (token !== cacheToken) {
    clearAttachmentBytes();
    cache.invalidate(() => true);
    cache = new ClientCache();
    cacheToken = token;
  }
  return token;
}

function freshness(path: string) {
  if (/^\/v1\/mailboxes\/[^/]+\/messages\/[^/]+\/attachments$/.test(path)) return 5 * minute;
  if (path === "/api/auth/get-session" || path === "/v1/mailboxes") return 5 * minute;
  if (/^\/v1\/mailboxes\/[^/]+\/messages\/[^/]+\/sender-photo$/.test(path)) return senderPhotoMaxAge;
  if (/^\/v1\/mailboxes\/[^/]+\/messages\/[^/?]+\?view=/.test(path)) return Infinity;
  if (/^\/v1\/mailboxes\/[^/]+\/messages\?/.test(path)) {
    const query = new URLSearchParams(path.slice(path.indexOf("?") + 1));
    return query.has("cursor") ? 5 * minute : minute;
  }
  if (/^\/v1\/mailboxes\/[^/]+\/(labels|categorization\/views)$/.test(path)) return 5 * minute;
  return 0;
}

export function peekRequest<T>(path: string, maxAge = freshness(path)) {
  if (sessionCache()) return cache.peek<T>(path, maxAge);
}

export function invalidateMailboxAccounts() {
  sessionCache();
  clearAttachmentBytes();
  cache.invalidate((key) => key === "/v1/mailboxes" || key.startsWith("/v1/mailboxes/"));
}

function invalidateAfterWrite(path: string, method: string, body: RequestInit["body"]) {
  const match = /^(\/v1\/mailboxes\/[^/]+)\/(messages|drafts|categorization)(?:\/|$)/.exec(path);
  if (!match || !["POST", "PUT", "PATCH", "DELETE"].includes(method) || path.split("?", 1)[0]?.endsWith("/batch-get") || path.endsWith("/propose")) return;
  const [, mailbox, resource] = match;
  if (resource === "drafts") {
    const draftId = path.slice(`${mailbox}/drafts/`.length).split(/[/?]/, 1)[0];
    if (draftId) attachmentBytes.invalidate((key) => key.startsWith(`${mailbox}/messages/${draftId}/attachments/`));
    cache.invalidate((key) => key.startsWith(mailbox + "/messages/") && key.endsWith("/attachments"));
  }
  const messagePath = path.replace(/\/category$/, "");
  if (resource === "messages" && method === "PATCH" && typeof body === "string") {
    const { action } = JSON.parse(body);
    if (action === "read" || action === "unread") {
      const id = decodeURIComponent(path.slice((mailbox + "/messages/").length));
      cache.update<{ messages: { id: string; unread?: boolean }[] }>(
        (key) => key.startsWith(mailbox + "/messages?"),
        (page) => ({ ...page, messages: page.messages.map((message) =>
          message.id === id ? { ...message, unread: action === "unread" } : message
        ) }),
      );
      return;
    }
  }
  cache.invalidate((key) =>
    (key.startsWith(mailbox + "/messages?") &&
      (resource !== "drafts" || key.includes("folder=drafts") || path.endsWith("/send"))) ||
    (resource === "categorization" && key === mailbox + "/categorization/views") ||
    (resource === "categorization" && key.startsWith(mailbox + "/messages/") && key.includes("?view=")) ||
    (resource === "messages" && key.startsWith(messagePath + "?"))
  );
}

export const senderPhotoMaxAge = 5 * minute;

export function senderPhotoKeys(mailboxId: string, messageId: string, senderEmail?: string | null) {
  const mailbox = `/v1/mailboxes/${encodeURIComponent(mailboxId)}`;
  const path = `${mailbox}/messages/${encodeURIComponent(messageId)}/sender-photo`;
  const address = senderEmail?.trim().toLowerCase();
  return { path, key: address ? `${mailbox}/sender-photos/${encodeURIComponent(address)}` : path };
}

export function peekSenderPhoto(mailboxId: string, messageId: string, senderEmail?: string | null) {
  const { path, key } = senderPhotoKeys(mailboxId, messageId, senderEmail);
  if (sessionCache()) return cache.peek<{ photo: string | null }>(key, freshness(path));
}

export function requestSenderPhoto(mailboxId: string, messageId: string, senderEmail: string | null | undefined, signal: AbortSignal) {
  const { path, key } = senderPhotoKeys(mailboxId, messageId, senderEmail);
  return cachedRequest<{ photo: string | null }>(path, { signal }, key, ({ photo }) => Boolean(photo));
}

export function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  return cachedRequest<T>(path, options, path);
}

export async function readAttachmentBytes(
  key: string, maxBytes: number, load: (token: string, signal: AbortSignal) => Promise<Blob>, signal?: AbortSignal,
) {
  const token = sessionCache();
  if (!token) throw new Error("Sign in again to download attachments.");
  const lifetime = attachmentLifetime.signal;
  const consumer = signal ? AbortSignal.any([signal, lifetime]) : lifetime;
  consumer.throwIfAborted();
  const result = await waitForConsumer(attachmentBytes.read(key, 5 * minute, async () => {
    lifetime.throwIfAborted();
    const blob = await load(token, AbortSignal.any([lifetime, AbortSignal.timeout(30_000)]));
    lifetime.throwIfAborted();
    if (getSessionToken() !== token) throw new Error("Your session changed. Try again.");
    return blob;
  }, (blob) => blob.size <= maxBytes), consumer);
  consumer.throwIfAborted();
  if (getSessionToken() !== token) throw new Error("Your session changed. Try again.");
  return result;
}

function waitForConsumer<T>(result: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    void result.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

async function cachedRequest<T>(path: string, options: RequestInit, key: string, shouldStore?: (value: T) => boolean): Promise<T> {
  const token = sessionCache();
  const method = options.method?.toUpperCase() ?? "GET";
  const headers = new Headers(options.headers);
  const auth = headers.get("Authorization");
  const maxAge = token && method === "GET" && (!auth || auth === `Bearer ${token}`) ? freshness(path) : 0;
  if (!maxAge || options.cache === "no-store") return sendRequest<T>(path, options, token);

  const signal = options.signal;
  signal?.throwIfAborted();
  const result = cache.read(key, options.cache === "reload" ? 0 : maxAge, async () => {
    if (getSessionToken() !== token) throw new Error("Your session changed. Try again.");
    return sendRequest<T>(path, { ...options, signal: AbortSignal.timeout(30_000) }, token);
  }, shouldStore);
  if (!signal) return result;
  // One consumer leaving the page must not cancel a request shared with another.
  return waitForConsumer(result, signal);
}

async function fetchRequest(path: string, options: RequestInit, token: string | null) {
  const headers = new Headers(options.headers);
  if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, { ...options, headers, cache: "no-store" });
  } catch {
    throw new Error("Could not reach the server. Check that it is running and try again.");
  }
  return response;
}

async function sendRequest<T>(path: string, options: RequestInit, token: string | null): Promise<T> {
  const response = await fetchRequest(path, options, token);
  const data = await response.json().catch(() => ({}));
  if (token !== getSessionToken()) throw new Error("Your session changed. Try again.");
  if (response.status === 401 || (path === "/api/auth/get-session" && !data?.user)) {
    cache.invalidate(() => true);
    clearAttachmentBytes();
  }
  if (!response.ok) throw new ApiError(response.status, typeof data.message === "string" ? data.message : "The server could not complete your request.");
  if (path === "/api/auth/get-session" && !data?.user) return null as T;
  invalidateAfterWrite(path, options.method?.toUpperCase() ?? "GET", options.body);
  return data as T;
}

export type AgentActivity = {
  id: string;
  action: "code" | "search" | "read" | "reasoning";
  status: "running" | "done" | "error";
  count?: number;
  durationMs?: number;
  summary?: string;
  code?: string;
  query?: string;
  preview?: { subject: string; sender: string; receivedAt?: string; snippet?: string }[];
  error?: string;
};

export type AgentConversationSummary = { id: string; mailboxId: string | null; title: string; updatedAt: string };
export type AgentConversation = Pick<AgentConversationSummary, "id" | "mailboxId" | "title"> & {
  turns: {
    id: string; prompt: string; reply: string | null; status: "pending" | "completed" | "failed";
    activity: AgentActivity[]; notes: string[]; durationMs: number | null;
  }[];
};

export type AgentProgressEvent =
  | { type: "conversation"; id: string; turnId: string }
  | { type: "activity"; activity: AgentActivity }
  | { type: "text-delta" | "progress"; text: string };

type AgentChatEvent =
  | AgentProgressEvent
  | { type: "reply"; text: string; conversationId: string; turnId: string; durationMs: number }
  | { type: "error"; message: string };

export async function streamAgentChat(
  input: { mailboxId?: string; conversationId?: string; text: string },
  onProgress: (event: AgentProgressEvent) => void,
  signal: AbortSignal,
) {
  const token = sessionCache();
  if (!token) throw new Error("Sign in to use Agent.");
  const response = await fetchRequest("/v1/agent/chat", {
    method: "POST",
    headers: { Accept: "application/x-ndjson" },
    body: JSON.stringify(input),
    signal,
  }, token);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(response.status, typeof data.message === "string" ? data.message : "Couldn’t start the agent.");
  }
  if (!response.headers.get("content-type")?.startsWith("application/x-ndjson")) {
    const data = await response.json();
    if (getSessionToken() !== token) throw new Error("Your session changed. Try again.");
    if (typeof data.text === "string" && typeof data.conversationId === "string") return data as Extract<AgentChatEvent, { type: "reply" }>;
    throw new Error("The agent returned an invalid reply.");
  }
  if (!response.body) throw new Error("The agent returned an empty response.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (getSessionToken() !== token) throw new Error("Your session changed. Try again.");
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      if (done && buffer) lines.push(buffer);
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line) as AgentChatEvent;
        if (event.type === "conversation" || event.type === "activity" || event.type === "text-delta" || event.type === "progress") onProgress(event);
        else if (event.type === "reply") return event;
        else if (event.type === "error") throw new Error(event.message);
      }
      if (done) break;
    }
    throw new Error("The agent stopped before replying. Try again.");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function signInWithProvider(provider: "google" | "microsoft", signal?: AbortSignal, onSaving?: () => void) {
  // Open the window synchronously in the web preview so browsers allow the popup.
  const native = isTauri();
  const popup = native ? null : window.open("about:blank", "_blank");
  if (!native && !popup) throw new Error("Allow popups for Mailbit to continue signing in.");
  if (popup) popup.opener = null;

  let flow: { id: string; secret: string; url: string } | undefined;
  let completed = false;
  try {
    flow = await request<{ id: string; secret: string; url: string }>("/api/auth/desktop/create", {
      method: "POST",
      body: JSON.stringify({ provider }),
    });
    signal?.throwIfAborted();
    if (native) await openUrl(flow.url);
    else if (popup) popup.location.replace(flow.url);

    const deadline = Date.now() + 5 * 60_000;
    while (Date.now() < deadline) {
      const result = await request<{ status: "pending" | "complete"; token?: string }>(`/api/auth/desktop/poll/${flow.id}`, {
        method: "POST",
        body: JSON.stringify({ secret: flow.secret }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
      });
      signal?.throwIfAborted();
      if (result.status === "complete" && result.token) {
        onSaving?.();
        await saveSession(result.token);
        completed = true;
        return;
      }
      if (popup?.closed) throw new Error("The sign-in window was closed.");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      signal?.throwIfAborted();
    }
    throw new Error("Sign-in timed out. Try again.");
  } finally {
    popup?.close();
    if (flow && !completed) {
      void request(`/api/auth/desktop/cancel/${flow.id}`, {
        method: "POST", body: JSON.stringify({ secret: flow.secret }), signal: AbortSignal.timeout(2500),
      }).catch(() => {});
    }
  }
}

export async function signOut() {
  const token = getSessionToken();
  if (isTauri()) await credentials("delete");
  try {
    await request("/api/auth/sign-out", { method: "POST" });
  } catch {
    // Local sign-out still completes if the server is unavailable.
  } finally {
    if (getSessionToken() === token) {
      nativeToken = null;
      clearLegacySession();
      sessionCache();
      window.dispatchEvent(new Event("mailbit-session-change"));
    }
  }
}

export function getSessionToken() {
  if (isTauri()) return nativeToken;
  const token = localStorage.getItem(tokenKey);
  if (token) return token;
  const legacyToken = sessionStorage.getItem(tokenKey);
  if (legacyToken) {
    localStorage.setItem(tokenKey, legacyToken);
    sessionStorage.removeItem(tokenKey);
  }
  return legacyToken;
}

export function restoreReaderSession(token: string) {
  if (isTauri()) nativeToken = token;
  else localStorage.setItem(tokenKey, token);
}

export function hasSession() {
  return Boolean(getSessionToken());
}
