<script lang="ts">
  import "../app.css";
  import { onMount } from "svelte";
  import { startDesktopSettingsSync } from "$lib/settings/desktop-sync";
  import { applyPrimaryColor } from "$lib/settings/ui.svelte";
  import { ModeWatcher } from "mode-watcher";

  let { children } = $props();

  applyPrimaryColor();
  onMount(startDesktopSettingsSync);
</script>

<ModeWatcher defaultMode="system" />

{@render children()}
