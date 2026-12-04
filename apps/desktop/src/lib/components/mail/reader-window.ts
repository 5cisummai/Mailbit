import { base } from "$app/paths";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo, once } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getSessionToken } from "$lib/api";

export async function openReaderWindow(mailboxId: string, messageId: string, folder: string, view: number) {
  const token = getSessionToken();
  if (!token) throw new Error("Sign in to open the message.");
  const params = new URLSearchParams({ mailbox: mailboxId, message: messageId, folder, view: String(view) });
  const url = `${base}/reader?${params}`;
  if (!isTauri()) {
    if (!window.open(url, "_blank", "popup,width=840,height=720")) throw new Error("Allow pop-ups to open the message in a new window.");
    return;
  }

  const label = `reader-${crypto.randomUUID()}`;
  // The new webview has its own session storage. Pass credentials only to that window.
  const unlisten = await once(`${label}-ready`, () => {
    if (getSessionToken() === token) void emitTo(label, "mailbit-reader-session", token).catch(() => {});
  });
  const timeout = setTimeout(unlisten, 10_000);
  const reader = new WebviewWindow(label, {
    url,
    title: "Mailbit Message",
    width: 840,
    height: 720,
    minWidth: 400,
    minHeight: 300,
  });
  await new Promise<void>((resolve, reject) => {
    void reader.once("tauri://created", () => resolve());
    void reader.once("tauri://error", () => {
      clearTimeout(timeout);
      unlisten();
      reject(new Error("Could not open the message window."));
    });
  });
}
