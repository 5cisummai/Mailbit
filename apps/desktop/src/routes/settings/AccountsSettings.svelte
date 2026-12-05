<script lang="ts">
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { ChevronRight } from "@lucide/svelte";
  import gmailIcon from "./gmail.svg";
  import outlookIcon from "./outlook.svg";
  import { apiOrigin, getSessionToken, invalidateMailboxAccounts, request } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import * as Avatar from "$lib/components/ui/avatar";
  import * as Item from "$lib/components/ui/item";
  import { authorizeProvider, loadAccounts, type Mailbox, type Provider } from "$lib/settings/accounts";

  type Profile = { name: string; email: string; image?: string | null };
  const lifetime = new AbortController();
  let profile = $state<Profile | null>(null);
  let profileLoading = $state(true);

  async function loadProfile() {
    const token = getSessionToken();
    profileLoading = true;
    try {
      const session = await request<{ user: Profile } | null>("/api/auth/get-session", {
        signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]),
      });
      if (!lifetime.signal.aborted && token === getSessionToken()) profile = session?.user ?? null;
    } catch {
      // The mailbox list can still load independently.
    } finally {
      if (!lifetime.signal.aborted) profileLoading = false;
    }
  }
  let mailboxes = $state<Mailbox[]>([]);
  let loading = $state(true);
  let error = $state("");
  let authorizing = $state(false);
  let activeProvider = $state<Provider>();
  let authorization: AbortController | undefined;
  const providers = [{ id: "google", name: "Gmail" }, { id: "microsoft", name: "Outlook" }] as const;
  let authorizationMessage = $state("");
  let authorizationError = $state(false);
  let refreshGeneration = 0;

  function openAuthorizationWindow() {
    if (isTauri()) {
      return { open: openUrl, isClosed: () => false, close: () => {} };
    }
    const popup = window.open("about:blank", "_blank");
    if (!popup) throw new Error("Allow popups for Mailbit to continue.");
    popup.opener = null;
    return {
      async open(url: string) { popup!.location.replace(url); },
      isClosed: () => popup.closed,
      close: () => popup.close(),
    };
  }

  async function authorize(provider: Provider, mailboxId?: string) {
    if (authorizing) return;
    activeProvider = provider;
    authorizing = true;
    authorizationError = false;
    authorizationMessage = "Complete authorization in your browser.";
    const controller = new AbortController();
    authorization = controller;
    try {
      const connectedId = await authorizeProvider(provider, {
        request, getToken: getSessionToken, apiOrigin, openWindow: openAuthorizationWindow,
        signal: AbortSignal.any([lifetime.signal, controller.signal]),
      }, mailboxId);
      if (!connectedId) {
        authorizationMessage = "Mailbox connection canceled.";
        return;
      }
      if (isTauri()) void invoke("record_mailbox_connection", { success: true }).catch(() => {});
      invalidateMailboxAccounts();
      if (lifetime.signal.aborted) return;
      authorizationMessage = "Mailbox connected.";
      await refresh();
    } catch (cause) {
      if (!lifetime.signal.aborted) {
        authorizationError = !controller.signal.aborted;
        if (authorizationError && isTauri()) void invoke("record_mailbox_connection", { success: false }).catch(() => {});
        authorizationMessage = controller.signal.aborted ? "Mailbox connection canceled." :
          cause instanceof Error && cause.message ? cause.message : "Authorization failed. Try again.";
      }
    } finally {
      authorization = undefined;
      if (!lifetime.signal.aborted) authorizing = false;
    }
  }

  async function refresh() {
    const generation = ++refreshGeneration;
    const token = getSessionToken();
    const isCurrent = () => !lifetime.signal.aborted && generation === refreshGeneration && token === getSessionToken();
    loading = true;
    error = "";
    try {
      const result = await loadAccounts(
        request,
        AbortSignal.any([lifetime.signal, AbortSignal.timeout(30_000)]),
      );
      if (isCurrent()) mailboxes = result;
    } catch (cause) {
      if (isCurrent()) {
        error = cause instanceof Error && cause.message ? cause.message : "Try again.";
      }
    } finally {
      if (isCurrent()) loading = false;
    }
  }

  onMount(() => {
    void loadProfile();
    void refresh();
    return () => lifetime.abort();
  });
</script>

<section aria-labelledby="account-profile-heading" class="flex flex-col gap-2">
  <h2 id="account-profile-heading" class="text-sm font-medium text-muted-foreground">Profile</h2>
  <Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
    <Item.Root size="sm" role="listitem" class="rounded-none">
      {#if profile}
        <Avatar.Root class="size-12 shrink-0" aria-hidden="true">
          {#if profile.image}<Avatar.Image src={profile.image} alt="" />{/if}
          <Avatar.Fallback>{(profile.name.trim() || profile.email).split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</Avatar.Fallback>
        </Avatar.Root>
        <Item.Content class="min-w-0">
          {#if profile.name.trim()}<Item.Title>{profile.name}</Item.Title>{/if}
          <Item.Description class="line-clamp-none break-all">{profile.email}</Item.Description>
        </Item.Content>
      {:else}
        <Item.Content>
          <p role="status" class="text-sm text-muted-foreground">{profileLoading ? "Loading profile…" : "Profile unavailable."}</p>
        </Item.Content>
        {#if !profileLoading}<Item.Actions><Button size="sm" variant="outline" onclick={loadProfile}>Retry</Button></Item.Actions>{/if}
      {/if}
    </Item.Root>
  </Item.Group>
</section>

<section aria-labelledby="account-mailboxes-heading" class="flex flex-col gap-2">
<h2 id="account-mailboxes-heading" class="text-sm font-medium text-muted-foreground">Mailboxes</h2>
<Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
  {#each providers as provider, index (provider.id)}
    {@const accounts = mailboxes.filter((mailbox) => mailbox.provider === provider.id)}
    {@const connecting = authorizing && activeProvider === provider.id}
    {@const failed = authorizationError && activeProvider === provider.id}
    {@const status = connecting ? "Connecting…" : loading ? "Loading…" : failed ? "Couldn’t connect" : error ? "Unavailable" : accounts.some((mailbox) => mailbox.connected) ? "Connected" : accounts.length ? "Needs attention" : ""}
    {#if index > 0}<Item.Separator />{/if}
    <Item.Root size="sm" role="listitem" class="rounded-none">
      <img src={provider.id === "google" ? gmailIcon : outlookIcon} alt="" class="size-5 shrink-0 object-contain" />
      <Item.Content><Item.Title>{provider.name}</Item.Title></Item.Content>
      <Item.Actions class="flex-wrap">
        {#if status}
          <span class="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
            <span class={["size-2 rounded-full", connecting || loading ? "bg-amber-500" : status === "Connected" ? "bg-green-500" : "bg-destructive"]} aria-hidden="true"></span>
            {status}
          </span>
        {/if}
        {#if connecting}
          <Button size="sm" variant="ghost" onclick={() => authorization?.abort()}>Cancel</Button>
        {:else if !loading && !error}
          <Button size="sm" variant="ghost" disabled={authorizing} aria-label={accounts.length ? `Add ${provider.name} mailbox` : `Set up ${provider.name}`} onclick={() => authorize(provider.id)}>
            {accounts.length ? "Add mailbox" : "Set up"} <ChevronRight />
          </Button>
        {/if}
      </Item.Actions>
    </Item.Root>
    {#each accounts as mailbox (mailbox.id)}
      <Item.Root size="sm" role="listitem" class="rounded-none pt-0 pl-12">
        <Item.Content class="min-w-0">
          <Item.Title class="break-all">{mailbox.email || "Email unavailable"}</Item.Title>
          {#if mailbox.status === "unavailable"}
            <Item.Description>Temporarily unavailable</Item.Description>
          {:else if !mailbox.connected}
            <Item.Description>Needs reconnecting</Item.Description>
          {:else if !mailbox.canSend || !mailbox.canModify}
            <Item.Description>Limited access</Item.Description>
          {/if}
        </Item.Content>
        {#if mailbox.status !== "unavailable" && (!mailbox.connected || !mailbox.canSend || !mailbox.canModify)}
          <Item.Actions><Button size="sm" variant="outline" disabled={loading || authorizing} onclick={() => authorize(provider.id, mailbox.id)}>Reconnect</Button></Item.Actions>
        {/if}
      </Item.Root>
    {/each}
    {#if activeProvider === provider.id && authorizationMessage}
      <Item.Root size="sm" role="listitem" class="rounded-none pt-0 pl-12">
        <Item.Content>
          <p class={["text-sm text-muted-foreground", { "text-destructive": authorizationError }]} role={authorizationError ? "alert" : "status"}>{authorizationMessage}</p>
        </Item.Content>
      </Item.Root>
    {/if}
  {/each}
  {#if error}
    <Item.Separator />
    <Item.Root size="sm" role="listitem" class="rounded-none">
      <Item.Content><p class="text-sm text-destructive" role="alert">Could not load mailboxes.</p></Item.Content>
      <Item.Actions><Button size="sm" variant="outline" onclick={refresh}>Retry</Button></Item.Actions>
    </Item.Root>
  {/if}
</Item.Group>
</section>
