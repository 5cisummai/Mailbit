<script lang="ts">
  import "../app.css";
  import { goto } from "$app/navigation";
  import { isTauri } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
  import { initializeSession } from "$lib/api";
  import { onMount } from "svelte";
  import { startDesktopSettingsSync } from "$lib/settings/desktop-sync";
  import { applyPrimaryColor } from "$lib/settings/ui.svelte";
  import WindowControls from "$lib/components/WindowControls.svelte";
  import { ModeWatcher } from "mode-watcher";
  import { toast } from "svelte-sonner";
  import { Toaster } from "$lib/components/ui/sonner";

  import { startDesktopUpdates } from "$lib/desktop-updates.svelte";

  let { children } = $props();

  applyPrimaryColor();
  let ready = $state(false);
  let sessionError = $state("");
  let cleanup: (() => void) | undefined;
  let unlistenMenu: (() => void) | undefined;
  let mounted = false;

  async function start() {
    sessionError = "";
    try {
      if (isTauri() && getCurrentWebviewWindow().label === "main") {
        await initializeSession();
      }
      if (!mounted) return;
      cleanup = startDesktopSettingsSync();
      ready = true;
    } catch (error) {
      sessionError = error instanceof Error ? error.message : "Mailbit could not restore your session.";
    }
  }

  onMount(() => {
    mounted = true;
    let menuListenerCancelled = false;
    if (isTauri() && /Windows/i.test(navigator.userAgent) && getCurrentWebviewWindow().label === "main") {
      void listen("mailbit-menu-new-message", async () => {
        try {
          await goto("/inbox");
          window.dispatchEvent(new Event("mailbit-menu-new-message"));
        } catch {
          toast.error("Could not open a new message.");
        }
      }).then((dispose) => {
        if (menuListenerCancelled) dispose();
        else unlistenMenu = dispose;
      }).catch(() => {
        toast.error("Windows menu actions could not be initialized. Restart Mailbit to try again.");
      });
    }
    const stopUpdates = startDesktopUpdates();
    void start();
    return () => {
      mounted = false;
      menuListenerCancelled = true;
      unlistenMenu?.();
      cleanup?.();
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
