import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

const apiUrl = (import.meta.env.VITE_API_URL || "http://localhost:3000").replace(/\/$/, "");
export const apiOrigin = new URL(apiUrl).origin;
const tokenKey = "mailbit.session";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const token = sessionStorage.getItem(tokenKey);
  if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
  if (options.body) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, { ...options, headers });
  } catch {
    throw new Error("Could not reach the server. Check that it is running and try again.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, typeof data.message === "string" ? data.message : "The server could not complete your request.");
  return data as T;
}

export async function signIn(email: string, password: string, name?: string) {
  const result = await request<{ token: string }>(name === undefined ? "/api/auth/sign-in/email" : "/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email, password, ...(name === undefined ? {} : { name }) }),
  });
  if (!result.token) throw new Error("Sign-in did not return a session.");
  sessionStorage.setItem(tokenKey, result.token);
  window.dispatchEvent(new Event("mailbit-session-change"));
}

export async function signInWithProvider(provider: "google" | "microsoft") {
  // Open the window synchronously in the web preview so browsers allow the popup.
  const native = isTauri();
  const popup = native ? null : window.open("about:blank", "_blank");
  if (!native && !popup) throw new Error("Allow popups for Mailbit to continue signing in.");
  if (popup) popup.opener = null;

  try {
    const flow = await request<{ id: string; secret: string; url: string }>("/api/auth/desktop/create", {
      method: "POST",
      body: JSON.stringify({ provider }),
    });
    if (native) await openUrl(flow.url);
    else if (popup) popup.location.replace(flow.url);

    const deadline = Date.now() + 5 * 60_000;
    while (Date.now() < deadline) {
      const result = await request<{ status: "pending" | "complete"; token?: string }>(`/api/auth/desktop/poll/${flow.id}`, {
        method: "POST",
        body: JSON.stringify({ secret: flow.secret }),
        signal: AbortSignal.timeout(10_000),
      });
      if (result.status === "complete" && result.token) {
        sessionStorage.setItem(tokenKey, result.token);
        window.dispatchEvent(new Event("mailbit-session-change"));
        return;
      }
      if (popup?.closed) throw new Error("The sign-in window was closed.");
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error("Sign-in timed out. Try again.");
  } catch (error) {
    popup?.close();
    throw error;
  }
}

export async function signOut() {
  const token = sessionStorage.getItem(tokenKey);
  try {
    await request("/api/auth/sign-out", { method: "POST" });
  } finally {
    if (sessionStorage.getItem(tokenKey) === token) {
      sessionStorage.removeItem(tokenKey);
      window.dispatchEvent(new Event("mailbit-session-change"));
    }
  }
}

export function getSessionToken() {
  return sessionStorage.getItem(tokenKey);
}

export function hasSession() {
  return Boolean(sessionStorage.getItem(tokenKey));
}
