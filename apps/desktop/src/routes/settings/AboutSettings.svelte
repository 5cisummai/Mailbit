<script lang="ts">
  import { onMount } from "svelte";
  import { getVersion } from "@tauri-apps/api/app";
  import { isTauri } from "@tauri-apps/api/core";
  import { Button } from "$lib/components/ui/button";
  import * as Item from "$lib/components/ui/item";
  import { diagnosticPlatform, formatDiagnostics, readAppVersion, type DiagnosticPlatform } from "$lib/settings/about";
  import { version as configuredVersion } from "../../../src-tauri/tauri.conf.json";

  let version = $state("Checking…");
  let platform = $state<DiagnosticPlatform>("Unknown");
  let ready = $state(false);
  let preview = $state(false);
  let copyStatus = $state("");
  let mounted = false;

  onMount(() => {
    mounted = true;
    platform = diagnosticPlatform(navigator.platform);
    preview = !isTauri();

    async function loadVersion() {
      const value = await readAppVersion(!preview, getVersion, configuredVersion);
      if (mounted) {
        version = value;
        ready = true;
      }
    }

    void loadVersion();
    return () => { mounted = false; };
  });

  async function copyDiagnostics() {
    copyStatus = "";
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(formatDiagnostics(version, platform));
      if (mounted) copyStatus = "Diagnostics copied.";
    } catch {
      if (mounted) copyStatus = "Could not copy diagnostics. You can copy the version and platform shown above.";
    }
  }
</script>

<Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
  <Item.Root size="sm" role="listitem" class="rounded-none">
    <Item.Content>
      <Item.Title>Mailbit version</Item.Title>
      <Item.Description>{version}{preview ? " · Browser preview" : ""}</Item.Description>
    </Item.Content>
  </Item.Root>
  <Item.Separator />
  <Item.Root size="sm" role="listitem" class="rounded-none">
    <Item.Content>
      <Item.Title>Platform</Item.Title>
      <Item.Description>{platform}</Item.Description>
    </Item.Content>
  </Item.Root>
  <Item.Separator />
  <Item.Root size="sm" role="listitem" class="rounded-none">
    <Item.Content>
      <Item.Title>Diagnostics</Item.Title>
      <Item.Description class="line-clamp-none">
        Copy only the app version and platform. This does not include account details, tokens, or mail contents.
      </Item.Description>
      {#if copyStatus}<p class="text-sm text-muted-foreground" role="status">{copyStatus}</p>{/if}
    </Item.Content>
    <Item.Actions>
      <Button variant="outline" size="sm" disabled={!ready} onclick={copyDiagnostics}>Copy diagnostics</Button>
    </Item.Actions>
  </Item.Root>
</Item.Group>
