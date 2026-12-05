import { tick } from "svelte";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { isTauri } from "@tauri-apps/api/core";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

const CHECK_INTERVAL = 60 * 60 * 1000;

type UpdateStatus = "idle" | "checking" | "available" | "download-error" | "downloading" | "current" | "ready" | "error";
let status = $state<UpdateStatus>("idle");
let progress = $state<number>();
let restarting = $state(false);
let update: Update | null = null;
let installed = false;
let inFlight: Promise<void> | undefined;

export const desktopUpdates = {
  get enabled() {
    return import.meta.env.VITE_DESKTOP_UPDATER === "true" &&
      isTauri() && getCurrentWebviewWindow().label === "main";
  },
  get status() { return status; },
  get progress() { return progress; },
  get restarting() { return restarting; },
};

export function checkForDesktopUpdates(): Promise<void> {
  if (!desktopUpdates.enabled || update) return Promise.resolve();
  return inFlight ??= findUpdate().finally(() => { inFlight = undefined; });
}

async function findUpdate() {
  try {
    status = "checking";
    update = await check({ timeout: 30_000 });
    status = update ? "available" : "current";
  } catch (error) {
    console.warn("Mailbit update check failed", error);
    status = "error";
  }
}

export async function downloadDesktopUpdate() {
  if (!update || (status !== "available" && status !== "download-error")) return;

  progress = undefined;
  status = "downloading";
  let totalBytes: number | undefined;
  let receivedBytes = 0;

  try {
    await update.download((event) => {
      if (event.event === "Started") {
        totalBytes = event.data.contentLength;
        if (totalBytes) progress = 0;
      } else if (event.event === "Progress") {
        receivedBytes += event.data.chunkLength;
        if (totalBytes) progress = Math.min(100, Math.round(receivedBytes / totalBytes * 100));
      } else {
        progress = 100;
      }
    }, { timeout: 300_000 });
    status = "ready";
  } catch (error) {
    console.warn("Mailbit update download failed", error);
    status = "download-error";
  }
}

export function startDesktopUpdates() {
  if (!desktopUpdates.enabled) return;
  void checkForDesktopUpdates();
  const timer = window.setInterval(() => void checkForDesktopUpdates(), CHECK_INTERVAL);
  return () => window.clearInterval(timer);
}

export async function restartToUpdate(saveDrafts: () => Promise<void>) {
  if (!update || status !== "ready" || restarting) return;
  restarting = true;
  try {
    await tick();
    await saveDrafts();
    if (!installed) {
      try {
        await update.install({ restartAfterInstall: true });
        installed = true;
      } catch (cause) {
        throw new Error("Could not install the update. Try Restart to update again.", { cause });
      }
    }
    try {
      if (!navigator.platform.startsWith("Win")) await relaunch();
    } catch (cause) {
      throw new Error("The update was installed. Quit and reopen Mailbit to finish updating.", { cause });
    }
  } finally {
    restarting = false;
  }
}
