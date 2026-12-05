import { invoke } from "@tauri-apps/api/core";
import { getSessionToken, request } from "$lib/api";

type MailboxActivity = {
  id: string;
  activity: { ids: string[] } | null;
};

export function setInboxBadge(unread: number) {
  void invoke("update_inbox_indicator", { unread, newMail: 0 }).catch((error) => {
    console.warn("Could not update the Mailbit Dock badge", error);
  });
}

export function startInboxActivity() {
  let token: string | null = null;
  let since = 0;
  const seenByMailbox = new Map<string, Set<string>>();
  let inFlight: AbortController | undefined;

  async function poll() {
    if (!token || inFlight) return;
    const controller = new AbortController();
    inFlight = controller;
    try {
      const { mailboxes } = await request<{ mailboxes: MailboxActivity[] }>(
        `/v1/mailboxes/inbox-activity?since=${since}`,
        { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]) },
      );
      if (controller.signal.aborted || token !== getSessionToken()) return;

      const connected = new Set(mailboxes.map(({ id }) => id));
      for (const id of seenByMailbox.keys()) {
        if (!connected.has(id)) seenByMailbox.delete(id);
      }

      let newMail = 0;
      for (const { id, activity } of mailboxes) {
        if (!activity) continue;
        const seen = seenByMailbox.get(id) ?? new Set<string>();
        for (const messageId of activity.ids) {
          if (!seen.has(messageId)) newMail++;
          seen.add(messageId);
        }
        seenByMailbox.set(id, seen);
      }
      if (newMail) await invoke("update_inbox_indicator", { newMail });
    } catch (error) {
      if (!controller.signal.aborted) console.warn("Could not update Mailbit inbox activity", error);
    } finally {
      if (inFlight === controller) inFlight = undefined;
    }
  }

  function sessionChanged() {
    const current = getSessionToken();
    if (token === current) return;
    inFlight?.abort();
    inFlight = undefined;
    token = current;
    since = Date.now();
    seenByMailbox.clear();
    setInboxBadge(0);
    void poll();
  }

  function onVisibilityChange() {
    if (document.visibilityState === "visible") void poll();
  }

  sessionChanged();
  document.addEventListener("visibilitychange", onVisibilityChange);
  const timer = window.setInterval(poll, 60_000);
  window.addEventListener("mailbit-session-change", sessionChanged);
  return () => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.clearInterval(timer);
    window.removeEventListener("mailbit-session-change", sessionChanged);
    inFlight?.abort();
  };
}
