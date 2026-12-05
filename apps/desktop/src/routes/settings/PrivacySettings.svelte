<script lang="ts">
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import { getSessionToken, request } from "$lib/api";

  let semantic = $state<{ enabled: boolean; available: boolean } | null>(null);
  let semanticBusy = $state(false);
  let semanticError = $state("");

  onMount(() => {
    if (!getSessionToken()) return;
    void request<{ enabled: boolean; available: boolean }>("/v1/settings/semantic-search", { cache: "no-store" })
      .then((value) => { semantic = value; })
      .catch(() => { semanticError = "Could not load the semantic search setting."; });
  });

  async function setSemanticSearch(enabled: boolean) {
    semanticBusy = true;
    semanticError = "";
    try {
      semantic = await request<{ enabled: boolean; available: boolean }>("/v1/settings/semantic-search", {
        method: "PUT",
        body: JSON.stringify({ enabled }),
      });
    } catch {
      semanticError = "Could not save the semantic search setting.";
    } finally {
      semanticBusy = false;
    }
  }

  let cloud = $state<{ enabled: boolean } | null>(null);
  let cloudError = $state("");
  let cloudBusy = $state(false);

  onMount(() => {
    if (!getSessionToken()) return;
    void request<{ enabled: boolean }>("/v1/settings/analytics", { cache: "no-store" })
      .then((value) => { cloud = value; })
      .catch(() => { cloudError = "Could not read cloud analytics settings."; });
  });

  async function setCloudAnalytics(enabled: boolean) {
    cloudBusy = true;
    cloudError = "";
    try {
      cloud = await request<{ enabled: boolean }>("/v1/settings/analytics", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
    } catch {
      cloudError = "Could not save your cloud analytics choice. Try again.";
    } finally {
      cloudBusy = false;
    }
  }

  type AnalyticsPreference = { enabled: boolean; installationId: string | null };
  let analytics = $state<AnalyticsPreference>({ enabled: false, installationId: null });
  let analyticsReady = $state(false);
  let analyticsBusy = $state(false);
  let analyticsError = $state("");

  onMount(() => {
    if (!isTauri()) return;
    void invoke<AnalyticsPreference>("analytics_preference").then((value) => {
      analytics = value;
      analyticsReady = true;
    }).catch(() => { analyticsError = "Could not read analytics settings."; });
  });

  async function setAnalytics(enabled: boolean) {
    analyticsBusy = true;
    analyticsError = "";
    try {
      analytics = await invoke<AnalyticsPreference>("set_analytics_preference", { enabled });
      if (enabled) void invoke("record_desktop_active").catch(() => {});
    } catch {
      analyticsError = "Could not save your choice. Try again.";
    } finally {
      analyticsBusy = false;
    }
  }

  import * as Item from "$lib/components/ui/item";
  import * as Select from "$lib/components/ui/select";
  import { Checkbox } from "$lib/components/ui/checkbox";
  import { remoteImageModes } from "$lib/settings/privacy";
  import { privacySettings } from "$lib/settings/privacy.svelte";
  import { readingSettings } from "$lib/settings/reading.svelte";
  import { mailListAvatarModes, uiSettings } from "$lib/settings/ui.svelte";
</script>

<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title><label for="privacy-semantic-search">Semantic mail search</label></Item.Title>
    <Item.Description id="privacy-semantic-description" class="line-clamp-none">
      Find emails by meaning. Mailbit sends cleaned email text and search queries to OpenAI through AI Gateway with zero data retention. Turning this off deletes your semantic index.
    </Item.Description>
    {#if semanticError}
      <p role="status" class="text-sm text-destructive">{semanticError}</p>
    {:else if semantic && !semantic.available}
      <p class="text-sm text-muted-foreground">Semantic search is unavailable on this server.</p>
    {/if}
  </Item.Content>
  <Item.Actions>
    <Checkbox id="privacy-semantic-search" aria-describedby="privacy-semantic-description"
      checked={semantic?.enabled ?? false} disabled={semanticBusy || !semantic || (!semantic.enabled && !semantic.available)}
      onCheckedChange={(checked) => void setSemanticSearch(checked === true)} />
  </Item.Actions>
</Item.Root>
<Item.Separator />
<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title id="remote-images-label">Remote images in messages</Item.Title>
    <Item.Description id="remote-images-description" class="line-clamp-none">
      Remote images can let senders know when you open a message.
    </Item.Description>
  </Item.Content>
  <Item.Actions>
    <Select.Root type="single" value={privacySettings.remoteImages} onValueChange={privacySettings.setRemoteImages}>
      <Select.Trigger size="sm" class="min-w-40 justify-between" aria-labelledby="remote-images-label" aria-describedby="remote-images-description">
        {remoteImageModes[privacySettings.remoteImages]}
      </Select.Trigger>
      <Select.Content>
        {#each Object.entries(remoteImageModes) as [value, label] (value)}
          <Select.Item {value} {label}>{label}</Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
  </Item.Actions>
</Item.Root>
<Item.Separator />
<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title id="privacy-avatars-label">Sender avatars</Item.Title>
    <Item.Description id="privacy-avatars-description" class="line-clamp-none">
      Control whether Mailbit loads sender photos.
    </Item.Description>
  </Item.Content>
  <Item.Actions>
    <Select.Root type="single" value={uiSettings.mailListAvatars} onValueChange={uiSettings.setMailListAvatars}>
      <Select.Trigger size="sm" class="min-w-40 justify-between" aria-labelledby="privacy-avatars-label" aria-describedby="privacy-avatars-description">
        {mailListAvatarModes[uiSettings.mailListAvatars]}
      </Select.Trigger>
      <Select.Content>
        {#each Object.entries(mailListAvatarModes) as [value, label] (value)}
          <Select.Item {value} {label}>{label}</Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
  </Item.Actions>
</Item.Root>
<Item.Separator />
<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title><label for="privacy-plain-text">Read as plain text</label></Item.Title>
    <Item.Description id="privacy-plain-text-description">Hide formatting and remote images.</Item.Description>
  </Item.Content>
  <Item.Actions>
    <Checkbox id="privacy-plain-text" aria-describedby="privacy-plain-text-description" checked={readingSettings.plainText} onCheckedChange={(checked) => readingSettings.setPlainText(checked === true)} />
  </Item.Actions>
</Item.Root>

<Item.Separator />
<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title><label for="privacy-analytics">Help improve Mailbit</label></Item.Title>
    <Item.Description id="privacy-analytics-description" class="line-clamp-none">
      Share limited app activity, app version, and operating system with PostHog. You can turn this off at any time.
    </Item.Description>
    {#if analytics.installationId}
      <button type="button" class="text-sm underline" onclick={() => {
        const id = analytics.installationId;
        if (id) void navigator.clipboard.writeText(id).catch(() => {
          analyticsError = "Could not copy your analytics ID.";
        });
      }}>Copy analytics ID</button>
    {/if}
    {#if analyticsError}<p role="alert">{analyticsError}</p>{/if}
  </Item.Content>
  <Item.Actions>
    <Checkbox id="privacy-analytics" aria-describedby="privacy-analytics-description"
      checked={analytics.enabled} disabled={!analyticsReady || analyticsBusy}
      onCheckedChange={(checked) => void setAnalytics(checked === true)} />
  </Item.Actions>
</Item.Root>

{#if cloud || cloudError}
  <Item.Separator />
  <Item.Root size="sm" role="listitem" class="rounded-none">
    <Item.Content>
      <Item.Title><label for="privacy-cloud-analytics">Share cloud feature usage</label></Item.Title>
      <Item.Description id="privacy-cloud-analytics-description" class="line-clamp-none">
        Share categorization setup and paid plan activations with PostHog using a separate analytics ID for your account.
      </Item.Description>
      {#if cloudError}<p role="alert">{cloudError}</p>{/if}
    </Item.Content>
    <Item.Actions>
      <Checkbox id="privacy-cloud-analytics" aria-describedby="privacy-cloud-analytics-description"
        checked={cloud?.enabled ?? false} disabled={!cloud || cloudBusy}
        onCheckedChange={(checked) => void setCloudAnalytics(checked === true)} />
    </Item.Actions>
  </Item.Root>
{/if}
