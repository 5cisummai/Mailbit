export type Mailbox = {
  id: string;
  provider: "google" | "microsoft";
  email: string | null;
  connected: boolean;
  status: "connected" | "needs_reconnect" | "unavailable";
  canModify: boolean;
  canSend: boolean;
};

type Request = <T>(path: string, options?: RequestInit) => Promise<T>;

export type Provider = Mailbox["provider"];

type AuthorizationWindow = {
  open(url: string): Promise<void>;
  isClosed(): boolean;
  close(): void;
};

type AuthorizationOptions = {
  request: Request;
  getToken: () => string | null;
  apiOrigin: string;
  openWindow: () => AuthorizationWindow;
  signal: AbortSignal;
};

function waitForNextPoll(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, 1000);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function authorizeProvider(provider: Provider, options: AuthorizationOptions, mailboxId?: string): Promise<string | null> {
  const token = options.getToken();
  if (!token) throw new Error("Sign in to connect a mailbox.");
  options.signal.throwIfAborted();
  // Open synchronously in response to the click, before the first await.
  const popup = options.openWindow();
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(5 * 60_000)]);
  let attempt: { id: string; secret: string } | undefined;
  let finished = false;
  const checkSession = () => {
    signal.throwIfAborted();
    if (options.getToken() !== token) throw new Error("Your session changed. Try again.");
  };
  try {
    const flow = await options.request<{ id: string; secret: string; url: string }>("/api/auth/desktop/create", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ provider, intent: "mailbox", mailboxId }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });
    checkSession();
    if (!/^[a-f0-9]{48}$/.test(flow.id) || !/^[a-f0-9]{64}$/.test(flow.secret)) {
      throw new Error("The server returned an invalid authorization attempt.");
    }
    attempt = flow;
    const url = new URL(flow.url);
    if (url.origin !== options.apiOrigin || url.pathname !== `/api/auth/desktop/start/${flow.id}` ||
      url.username || url.password || url.search || url.hash) {
      throw new Error("The server returned an invalid authorization address.");
    }
    await popup.open(url.href);
    checkSession();
    while (true) {
      const result = await options.request<{ status: "pending" | "complete" | "canceled" | "failed"; mailboxId?: string; message?: string }>(`/api/auth/desktop/poll/${flow.id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ secret: flow.secret }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      });
      checkSession();
      if (result.status === "complete" && result.mailboxId) {
        finished = true;
        return result.mailboxId;
      }
      if (result.status === "canceled") {
        finished = true;
        return null;
      }
      if (result.status === "failed") {
        finished = true;
        throw new Error(result.message || "Could not connect the mailbox.");
      }
      if (result.status !== "pending") throw new Error("The server returned an invalid authorization status.");
      if (popup.isClosed()) return null;
      await waitForNextPoll(signal);
    }
  } catch (error) {
    if (signal.aborted && !options.signal.aborted) throw new Error("Authorization timed out. Try again.");
    throw error;
  } finally {
    popup.close();
    if (!finished && attempt && options.getToken() === token) {
      await options.request(`/api/auth/desktop/cancel/${attempt.id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ secret: attempt.secret }),
        signal: AbortSignal.timeout(2500),
      }).catch(() => {});
    }
  }
}

export async function loadAccounts(request: Request, signal: AbortSignal): Promise<Mailbox[]> {
  const { mailboxes } = await request<{ mailboxes: Mailbox[] }>("/v1/mailboxes", { signal });
  return mailboxes;
}

export function accountDetails(mailbox: Mailbox) {
  const provider = mailbox.provider === "google" ? "Gmail" : "Outlook";
  return {
    provider,
    identity: mailbox.email || `Email unavailable · Mailbox ID: ${mailbox.id}`,
    read: mailbox.connected ? "Read access granted" : "Read access not granted",
    modify: mailbox.canModify ? "Modify access granted" : "Modify access not granted",
    send: mailbox.canSend ? "Send access granted" : "Send access not granted",
  };
}
