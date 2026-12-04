<script lang="ts">
  import "../app.css";
  import { isTauri } from "@tauri-apps/api/core";
  import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
  import { initializeSession } from "$lib/api";
  import { onMount } from "svelte";
  import { startDesktopSettingsSync } from "$lib/settings/desktop-sync";
  import { applyPrimaryColor } from "$lib/settings/ui.svelte";
  import { ModeWatcher } from "mode-watcher";
  import { Toaster } from "$lib/components/ui/sonner";

  import SendFlight from "$lib/components/mail/SendFlight.svelte";

  let { children } = $props();

  applyPrimaryColor();
  let ready = $state(false);
  let sessionError = $state("");
  let cleanup: (() => void) | undefined;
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
    void start();
    return () => {
      mounted = false;
      cleanup?.();
    };
  });
</script>

<ModeWatcher defaultMode="system" />

{#if ready}
  {@render children()}
{:else if sessionError}
  <main class="grid min-h-screen place-content-center gap-3 text-center">
    <p role="alert">{sessionError}</p>
    <button type="button" class="underline" onclick={start}>Try again</button>
  </main>
{/if}
<Toaster position="bottom-right" />
<SendFlight />
