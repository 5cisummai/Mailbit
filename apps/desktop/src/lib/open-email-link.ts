import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { emailLinkUrl } from "./email-links";

export async function openEmailLink(destination: string) {
  const url = emailLinkUrl(destination);
  if (!url) throw new Error("This link is invalid.");
  if (isTauri()) await openUrl(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}
