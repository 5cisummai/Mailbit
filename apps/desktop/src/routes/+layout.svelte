<script lang="ts">
  import "../app.css";
  import { goto } from "$app/navigation";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
  import { hasSession, initializeSession } from "$lib/api";
  import { onMount } from "svelte";
  import { startDesktopSettingsSync } from "$lib/settings/desktop-sync";
  import { applyPrimaryColor } from "$lib/settings/ui.svelte";
  import WindowControls from "$lib/components/WindowControls.svelte";
  import { ModeWatcher } from "mode-watcher";
  import { toast } from "svelte-sonner";
  import { Toaster } from "$lib/components/ui/sonner";

  import { checkForDesktopUpdates, desktopUpdates, startDesktopUpdates } from "$lib/desktop-updates.svelte";
  import { startInboxActivity } from "$lib/inbox-activity";
  import { composeRequests, parseMailto } from "$lib/compose-requests.svelte";
  import { page } from "$app/state";
  import { isMailFolderId } from "$lib/components/mail/folders";

  let { children } = $props();

  applyPrimaryColor();
  let ready = $state(false);
  let sessionError = $state("");
  let cleanup: (() => void) | undefined;
  let stopInboxActivity: (() => void) | undefined;
  const mainWindow = isTauri() && getCurrentWebviewWindow().label === "main";
  const mac = mainWindow && /Macintosh/i.test(navigator.userAgent);
  let mounted = false;

  async function start() {
    sessionError = "";
    try {
      if (mainWindow) {
        await initializeSession();
      }
      if (!mounted) return;
      cleanup = startDesktopSettingsSync();
      ready = true;
      if (mac) {
        stopInboxActivity = startInboxActivity();
        void receiveMailto();
      }
    } catch (error) {
      sessionError = error instanceof Error ? error.message : "Mailbit could not restore your session.";
    }
  }

  async function showComposeRequests() {
    if (!mounted || !ready) return;
    if (!hasSession()) {
      toast.info("Sign in to compose your message.");
      return;
    }
    const path = page.url.pathname;
    if (!isMailFolderId(path.slice(1)) && path !== "/onboarding") await goto("/inbox");
  }

  async function receiveMailto() {
    if (!ready) return;
    try {
      const links = await invoke<string[]>("take_mailto_links");
      if (!mounted) return;
      for (const link of links) {
        try {
          const { hasCopyRecipients, ...draft } = parseMailto(link);
          composeRequests.pending.push(draft);
          if (hasCopyRecipients) toast.warning("This link includes Cc or Bcc recipients. Mailbit supports To recipients only.");
        } catch {
          toast.error("Could not read this mail link.");
        }
      }
      if (links.length) await showComposeRequests();
    } catch {
      toast.error("Could not open the mail link.");
    }
  }

  onMount(() => {
    mounted = true;
    const disposers: (() => void)[] = [];
    function listenTo(event: string, handler: () => void | Promise<void>) {
      void listen(event, () => {
        void Promise.resolve().then(handler).catch(() => toast.error("Could not complete the Mailbit menu action."));
      }).then((dispose) => {
        if (mounted) {
          disposers.push(dispose);
          if (event === "mailbit-mailto") void receiveMailto();
        }
        else dispose();
      }).catch(() => toast.error("Mailbit menu actions could not be initialized. Restart Mailbit to try again."));
    }

    if (mainWindow) {
      listenTo("mailbit-menu-new-message", async () => {
        composeRequests.pending.push(null);
        await showComposeRequests();
      });
    }
    if (mac) {
      listenTo("mailbit-mailto", receiveMailto);
      listenTo("mailbit-menu-settings", () => goto("/settings"));
      listenTo("mailbit-menu-check-for-updates", async () => {
        if (!desktopUpdates.enabled) {
          toast.info("Update checks are unavailable in this build.");
          return;
        }
        await goto("/settings?section=about");
        await checkForDesktopUpdates();
      });
    }
    const stopUpdates = startDesktopUpdates();
    void start();
    return () => {
      mounted = false;
      for (const dispose of disposers) dispose();
      cleanup?.();
      stopInboxActivity?.();
      stopUpdates?.();
    };
  });
</script>

<ModeWatcher defaultMode="system" />

<WindowControls />

{#if ready}
  {@render children()}
{:else if sessionError}
  <main class="grid min-h-screen place-content-center gap-3 text-center">
    <p role="alert">{sessionError}</p>
    <button type="button" class="underline" onclick={start}>Try again</button>
  </main>
{/if}
<Toaster position="bottom-right" />
