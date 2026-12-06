<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { getVersion } from "@tauri-apps/api/app";
  import { isTauri } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { toast } from "svelte-sonner";
  import { Button } from "$lib/components/ui/button";
  import * as Item from "$lib/components/ui/item";
  import { diagnosticPlatform, formatDiagnostics, readAppVersion, type DiagnosticPlatform } from "$lib/settings/about";
  import { version as configuredVersion } from "../../../src-tauri/tauri.conf.json";

  import { checkForDesktopUpdates, desktopUpdates, downloadDesktopUpdate } from "$lib/desktop-updates.svelte";

  const updateMessages = {
    idle: "",
    checking: "Checking for updates…",
    available: "Update available.",
    "download-error": "Could not download the update. Check your connection and try again.",
    downloading: "Downloading update…",
    current: "Mailbit is up to date.",
    ready: "Update ready. Choose Restart to update in the mail sidebar.",
    error: "Could not update Mailbit. Check your connection and try again.",
  };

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

  function openLegalLink(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
    if (!isTauri()) return;
    event.preventDefault();
    void openUrl(event.currentTarget.href).catch(() => toast.error("Could not open the link."));
  }

  async function copyDiagnostics() {
    copyStatus = "";
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(formatDiagnostics(version, platform));
      if (mounted) copyStatus = "Copied to clipboard.";
    } catch {
      if (mounted) copyStatus = "Could not copy diagnostics. You can copy the version and platform shown above.";
    }
  }
</script>

<div class="flex flex-col gap-6">
  <section aria-labelledby="app-details-heading" class="flex flex-col gap-2">
    <h2 id="app-details-heading" class="text-sm font-medium text-muted-foreground">App details</h2>
    <Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
      <Item.Root size="sm" role="listitem" class="rounded-none">
        <Item.Content><Item.Title>Version</Item.Title></Item.Content>
        <Item.Actions><span class="text-sm text-muted-foreground">{version}{preview ? " · Browser preview" : ""}</span></Item.Actions>
      </Item.Root>
      <Item.Separator />
      <Item.Root size="sm" role="listitem" class="rounded-none">
        <Item.Content><Item.Title>Platform</Item.Title></Item.Content>
        <Item.Actions><span class="text-sm text-muted-foreground">{platform}</span></Item.Actions>
      </Item.Root>
    </Item.Group>
  </section>

  {#if desktopUpdates.enabled}
    <section aria-labelledby="updates-heading" class="flex flex-col gap-2">
      <h2 id="updates-heading" class="text-sm font-medium text-muted-foreground">Software updates</h2>
      <Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
        <Item.Root size="sm" role="listitem" class="rounded-none">
          <Item.Content>
            <Item.Title>Mailbit updates</Item.Title>
            <Item.Description class="line-clamp-none" role="status">{updateMessages[desktopUpdates.status]}</Item.Description>
          </Item.Content>
          <Item.Actions>
            {#if desktopUpdates.status === "available" || desktopUpdates.status === "download-error"}
              <Button size="sm" onclick={downloadDesktopUpdate}>{desktopUpdates.status === "download-error" ? "Retry download" : "Download update"}</Button>
            {:else}
              <Button variant="outline" size="sm" disabled={["checking", "downloading", "ready"].includes(desktopUpdates.status)} onclick={checkForDesktopUpdates}>Check for updates</Button>
            {/if}
          </Item.Actions>
        </Item.Root>
      </Item.Group>
    </section>
  {/if}

  <section aria-labelledby="troubleshooting-heading" class="flex flex-col gap-2">
    <h2 id="troubleshooting-heading" class="text-sm font-medium text-muted-foreground">Troubleshooting</h2>
    <Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
      <Item.Root size="sm" role="listitem" class="rounded-none">
        <Item.Content>
          <Item.Title>Copy diagnostics</Item.Title>
          <Item.Description class="line-clamp-none">
            Copy your app version and platform to share when getting help.
          </Item.Description>
          {#if copyStatus}<p class="text-sm text-muted-foreground" role="status">{copyStatus}</p>{/if}
        </Item.Content>
        <Item.Actions>
          <Button variant="outline" size="sm" disabled={!ready} onclick={copyDiagnostics}>Copy</Button>
        </Item.Actions>
      </Item.Root>
    </Item.Group>
  </section>

  <section aria-labelledby="legal-heading" class="flex flex-col gap-2">
    <h2 id="legal-heading" class="text-sm font-medium text-muted-foreground">Legal</h2>
    <Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
      <Item.Root size="sm" role="listitem" class="rounded-none">
        <Item.Content><Item.Title><a href="https://www.getmailbit.app/privacy" target="_blank" rel="noopener noreferrer" onclick={openLegalLink}>Privacy Policy</a></Item.Title></Item.Content>
      </Item.Root>
      <Item.Separator />
      <Item.Root size="sm" role="listitem" class="rounded-none">
        <Item.Content><Item.Title><a href="https://www.getmailbit.app/terms" target="_blank" rel="noopener noreferrer" onclick={openLegalLink}>Terms of Service</a></Item.Title></Item.Content>
      </Item.Root>
    </Item.Group>
  </section>
  {#if import.meta.env.DEV}
    <section aria-labelledby="debug-heading" class="flex flex-col gap-2">
      <h2 id="debug-heading" class="text-sm font-medium text-muted-foreground">Debug</h2>
      <Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
        <Item.Root size="sm" role="listitem" class="rounded-none">
          <Item.Content><Item.Title>Reset onboarding</Item.Title><Item.Description>Preview onboarding again without disconnecting your mailbox.</Item.Description></Item.Content>
          <Item.Actions><Button variant="outline" size="sm" onclick={() => goto("/onboarding?preview=1")}>Reset</Button></Item.Actions>
        </Item.Root>
      </Item.Group>
    </section>
  {/if}
</div>
