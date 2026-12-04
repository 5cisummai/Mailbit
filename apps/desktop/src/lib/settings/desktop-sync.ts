import { getSessionToken, request } from "../api";
import { onPortableChange, setPortableAccountScoped, type PortablePatch } from "./portable";
import { readingSettings } from "./reading.svelte";
import { SettingsSync } from "./sync";
import { uiSettings } from "./ui.svelte";

const identityKey = "mailbit.settings.session-identity";
const cachePrefix = "mailbit.settings.account.";

function apply(settings: PortablePatch) {
  if (settings.appearance !== undefined) uiSettings.setAppearance(settings.appearance);
  if (settings.primaryColor !== undefined) uiSettings.setPrimaryColor(settings.primaryColor);
  if (settings.mailListDensity !== undefined) uiSettings.setMailListDensity(settings.mailListDensity);
  if (settings.mailListAvatars !== undefined) uiSettings.setMailListAvatars(settings.mailListAvatars);
  if (settings.mailListLabels !== undefined) uiSettings.mailListLabels.set(settings.mailListLabels);
  if (settings.mailListSnippets !== undefined) uiSettings.mailListSnippets.set(settings.mailListSnippets);
  if (settings.readingTextSize !== undefined) readingSettings.setTextSize(settings.readingTextSize);
  if (settings.markRead !== undefined) readingSettings.setMarkRead(settings.markRead);
  if (settings.plainTextReading !== undefined) readingSettings.setPlainText(settings.plainTextReading);
}

function cachedIdentity(token: string | null): string | null {
  if (!token) return null;
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(identityKey) ?? "null");
    if (saved && typeof saved === "object" && "token" in saved && "userId" in saved &&
      saved.token === token && typeof saved.userId === "string" && saved.userId) return saved.userId;
  } catch {
    // A missing or malformed association cannot establish ownership.
  }
  return null;
}

export function startDesktopSettingsSync() {
  setPortableAccountScoped(true);
  const sync = new SettingsSync({
    getToken: getSessionToken,
    async getIdentity(token) {
      const session = await request<unknown>("/api/auth/get-session", {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (!session || typeof session !== "object" || !("user" in session) ||
        !session.user || typeof session.user !== "object" || !("id" in session.user) ||
        typeof session.user.id !== "string" || !session.user.id) throw new Error("Could not verify settings account");
      if (getSessionToken() === token) {
        try { sessionStorage.setItem(identityKey, JSON.stringify({ token, userId: session.user.id })); }
        catch { /* Sync can continue in memory. */ }
      }
      return session.user.id;
    },
    getSettings: (token) => request("/v1/settings", {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(15_000),
    }),
    patchSettings: (token, patch) => request("/v1/settings", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(patch),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    }),
    readCache: (id) => {
      const raw = localStorage.getItem(cachePrefix + encodeURIComponent(id));
      return raw === null ? null : JSON.parse(raw);
    },
    writeCache: (id, cache) => localStorage.setItem(cachePrefix + encodeURIComponent(id), JSON.stringify(cache)),
    apply,
    report: (error) => console.warn("Settings sync is paused; changes will be retried.", error),
  });
  const unsubscribe = onPortableChange((patch) => sync.changed(patch));
  const sessionChanged = () => {
    const token = getSessionToken();
    setPortableAccountScoped(true);
    if (!token) {
      try { sessionStorage.removeItem(identityKey); } catch { /* Storage is optional. */ }
    }
    sync.switchSession(token, cachedIdentity(token));
    if (!token) setPortableAccountScoped(false);
  };
  const retry = () => sync.refresh();
  window.addEventListener("mailbit-session-change", sessionChanged);
  window.addEventListener("online", retry);
  const timer = window.setInterval(retry, 30_000);
  sessionChanged();
  return () => {
    unsubscribe();
    window.removeEventListener("mailbit-session-change", sessionChanged);
    window.removeEventListener("online", retry);
    window.clearInterval(timer);
    sync.switchSession(null);
    setPortableAccountScoped(false);
  };
}
