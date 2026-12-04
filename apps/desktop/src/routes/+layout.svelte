<script lang="ts">
  import "../app.css";
  import { onMount } from "svelte";
  import { startDesktopSettingsSync } from "$lib/settings/desktop-sync";
  import { applyPrimaryColor } from "$lib/settings/ui.svelte";
  import { ModeWatcher } from "mode-watcher";
  import { Toaster } from "$lib/components/ui/sonner";
  import SendFlight from "$lib/components/mail/SendFlight.svelte";

  let { children } = $props();

  applyPrimaryColor();
  onMount(startDesktopSettingsSync);
</script>

<ModeWatcher defaultMode="system" />

{@render children()}
<Toaster position="bottom-right" />
<SendFlight />
