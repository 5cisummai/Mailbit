<script lang="ts">
  import { timeZonePreference, timeZones } from "$lib/settings/time-zone.svelte";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { Plus, RefreshCw } from "@lucide/svelte";
  import gmailIcon from "./gmail.svg";
  import outlookIcon from "./outlook.svg";
  import { apiOrigin, getSessionToken, invalidateMailboxAccounts, request } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import * as Avatar from "$lib/components/ui/avatar";
  import * as Item from "$lib/components/ui/item";
  import * as Select from "$lib/components/ui/select";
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
  let activeMailboxId = $state<string>();
  let mailboxToRemove = $state<Mailbox | null>(null);
  let removing = $state(false);
  let removalError = $state("");
  let checkingMailboxId = $state<string>();
  let checkError = $state<{ id: string; message: string }>();
  let authorization: AbortController | undefined;
  const providers = [{ id: "google", name: "Gmail" }, { id: "microsoft", name: "Outlook" }] as const;
  let authorizationMessage = $state("");
  let authorizationError = $state(false);
  let refreshGeneration = 0;
  const busyWithMailbox = $derived(loading || authorizing || Boolean(checkingMailboxId) || removing);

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
    if (busyWithMailbox) return;
    activeProvider = provider;
    activeMailboxId = mailboxId;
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
      authorizationMessage = "Authorization complete.";
      await refresh(true);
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

  async function checkMailbox(id: string) {
    if (busyWithMailbox) return;
    checkingMailboxId = id;
    checkError = undefined;
    const token = getSessionToken();
    const isCurrent = () => !lifetime.signal.aborted && token === getSessionToken();
    try {
      const { mailbox } = await request<{ mailbox: Mailbox }>(`/v1/mailboxes/${encodeURIComponent(id)}`, {
        cache: "no-store",
        signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]),
      });
      if (isCurrent()) mailboxes = mailboxes.map((current) => current.id === id ? mailbox : current);
    } catch (cause) {
      if (isCurrent()) checkError = { id, message: cause instanceof Error ? cause.message : "Could not check this mailbox. Try again." };
    } finally {
      if (isCurrent()) checkingMailboxId = undefined;
    }
  }

  async function removeMailbox() {
    if (!mailboxToRemove || busyWithMailbox) return;
    const { id } = mailboxToRemove;
    removing = true;
    removalError = "";
    try {
      await request(`/v1/mailboxes/${encodeURIComponent(id)}`, {
        method: "DELETE",
        signal: AbortSignal.timeout(15_000),
      });
      invalidateMailboxAccounts();
      if (lifetime.signal.aborted) return;
      mailboxes = mailboxes.filter((mailbox) => mailbox.id !== id);
      if (activeMailboxId === id) {
        activeMailboxId = undefined;
        activeProvider = undefined;
        authorizationMessage = "";
      }
      if (checkError?.id === id) checkError = undefined;
      mailboxToRemove = null;
    } catch (cause) {
      if (!lifetime.signal.aborted) {
        removalError = cause instanceof Error ? cause.message : "Could not remove this mailbox. Try again.";
      }
    } finally {
      removing = false;
    }
  }

  async function refresh(reload = false) {
    const generation = ++refreshGeneration;
    const token = getSessionToken();
    const isCurrent = () => !lifetime.signal.aborted && generation === refreshGeneration && token === getSessionToken();
    loading = true;
    error = "";
    try {
      const result = await loadAccounts(
        (path, options) => request(path, { ...options, cache: reload ? "reload" : options?.cache }),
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
    <Item.Root id="profile-time-zone" size="sm" role="listitem" class="rounded-none border-t">
      <Item.Content>
        <span id="profile-time-zone-label" class="text-sm font-medium">Time zone</span>
        <Item.Description id="profile-time-zone-description">Controls inbox date groups and message times.</Item.Description>
      </Item.Content>
      <Item.Actions>
        <Select.Root type="single" value={timeZonePreference.value} onValueChange={timeZonePreference.set}>
          <Select.Trigger size="sm" class="max-w-52 justify-between" aria-labelledby="profile-time-zone-label" aria-describedby="profile-time-zone-description">
            {timeZonePreference.value === "auto" ? "Auto (device time zone)" : timeZonePreference.value.replaceAll("_", " ")}
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="auto" label="Auto (device time zone)">Auto (device time zone)</Select.Item>
            {#each timeZones as zone (zone)}
              {@const label = zone.replaceAll("_", " ")}
              <Select.Item value={zone} {label}>{label}</Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </Item.Actions>
    </Item.Root>
  </Item.Group>
</section>

{#snippet authorizationFeedback()}
  {#if authorizationMessage}
    <div class={["flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-sm", authorizationError ? "border-destructive/25 bg-destructive/5 text-destructive" : "border-border bg-muted/50 text-muted-foreground"]}>
      <p role={authorizationError ? "alert" : "status"}>{authorizationMessage}</p>
      {#if authorizing}
        <Button size="sm" variant="ghost" class="-my-1 shrink-0" onclick={() => authorization?.abort()}>Cancel</Button>
      {:else if authorizationError && activeProvider}
        <Button size="sm" variant="outline" class="-my-1 shrink-0" onclick={() => {
          if (activeProvider) void authorize(activeProvider, activeMailboxId);
        }}>Retry</Button>
      {/if}
    </div>
  {/if}
{/snippet}

<section aria-labelledby="account-mailboxes-heading" class="flex flex-col gap-3">
  <div class="flex items-center justify-between gap-3">
    <h2 id="account-mailboxes-heading" class="text-sm font-medium text-muted-foreground">Mailboxes</h2>
    <Button size="sm" variant="ghost" disabled={busyWithMailbox} onclick={() => refresh(true)}>
      <RefreshCw class={loading ? "motion-safe:animate-spin" : ""} />{loading ? "Checking…" : "Check connections"}
    </Button>
  </div>

  {#if error}
    <div class="flex items-center justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive/5 p-3">
      <p role="alert" class="text-sm text-destructive">{error}</p>
      <Button size="sm" variant="outline" disabled={busyWithMailbox} onclick={() => refresh(true)}>Retry</Button>
    </div>
  {/if}

  {#if loading && !mailboxes.length}
    <p role="status" class="rounded-xl border border-border p-4 text-sm text-muted-foreground">Checking mailboxes…</p>
  {:else if !error || mailboxes.length}
    {#each providers as provider (provider.id)}
      {@const accounts = mailboxes.filter((mailbox) => mailbox.provider === provider.id)}
      {@const adding = activeProvider === provider.id && !activeMailboxId}
      <section aria-label={provider.name} class="overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-xs">
        <div class="flex flex-wrap items-center justify-between gap-3 bg-muted/30 px-4 py-3">
          <div class="flex items-center gap-2.5">
            <img src={provider.id === "google" ? gmailIcon : outlookIcon} alt="" class="size-5 shrink-0 object-contain" />
            <h3 class="text-sm font-semibold">{provider.name}</h3>
          </div>
          <Button size="sm" variant="outline" disabled={busyWithMailbox}
            aria-label={`Add ${provider.name} mailbox`} onclick={() => authorize(provider.id)}>
            <Plus /> Add mailbox
          </Button>
        </div>
        {#if accounts.length}
          <ul class="divide-y divide-border border-t border-border">
            {#each accounts as mailbox (mailbox.id)}
              {@const busy = (authorizing && activeMailboxId === mailbox.id) || checkingMailboxId === mailbox.id}
              {@const limited = mailbox.connected && (!mailbox.canModify || !mailbox.canSend)}
              {@const needsReconnect = mailbox.status === "needs_reconnect" || (!mailbox.connected && mailbox.status !== "unavailable")}
              {@const unavailable = mailbox.status === "unavailable"}
              {@const label = busy ? (authorizing ? "Authorizing…" : "Checking…") : needsReconnect ? "Reconnect required" : unavailable ? "Temporarily unavailable" : limited ? "Limited access" : "Connected"}
              <li class="flex flex-col gap-3 px-4 pt-3 pb-4">
                <div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                  <div class="min-w-0 space-y-1">
                    <p class="break-all text-sm font-medium">{mailbox.email || "Email address unavailable"}</p>
                    <span role="status" class={["inline-flex items-center gap-1.5 text-xs font-medium",
                      busy ? "text-muted-foreground" : needsReconnect ? "text-destructive" : unavailable || limited ? "text-amber-800 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"]}>
                      <span aria-hidden="true" class={["size-2 shrink-0 rounded-full",
                        busy ? "bg-muted-foreground motion-safe:animate-pulse" : needsReconnect ? "bg-destructive" : unavailable || limited ? "bg-amber-500" : "bg-emerald-500"]}></span>
                      {label}
                    </span>
                  </div>
                  <div class="flex flex-wrap gap-1">
                    {#if unavailable}
                      <Button size="sm" variant="outline" disabled={busyWithMailbox} onclick={() => checkMailbox(mailbox.id)}>Retry connection</Button>
                    {/if}
                    <Button size="sm" variant={needsReconnect || limited ? "outline" : "ghost"} disabled={busyWithMailbox}
                      aria-label={`${limited ? "Update access for" : "Reconnect"} ${mailbox.email || provider.name}`} onclick={() => authorize(provider.id, mailbox.id)}>
                      {limited ? "Update access" : "Reconnect"}
                    </Button>
                    <Button size="sm" variant="ghost" class="text-destructive" disabled={busyWithMailbox}
                      aria-label={`Remove ${mailbox.email || provider.name} mailbox`}
                      onclick={() => { removalError = ""; mailboxToRemove = mailbox; }}>
                      Remove
                    </Button>
                  </div>
                </div>
                {#if needsReconnect}
                  <p class="text-xs text-muted-foreground">Sign in again to restore access to this mailbox.</p>
                {:else if unavailable}
                  <p class="text-xs text-muted-foreground">Mailbit couldn’t reach this mailbox. Try checking the connection again.</p>
                {:else if limited}
                  <p class="text-xs text-muted-foreground">You can read mail. {mailbox.canSend ? "Mail changes and drafts need permission." : mailbox.canModify ? "Sending needs permission." : "Sending, mail changes, and drafts need permission."}</p>
                {/if}
                {#if checkError?.id === mailbox.id}
                  <p role="alert" class="text-sm text-destructive">{checkError.message}</p>
                {/if}
                {#if activeProvider === provider.id && activeMailboxId === mailbox.id}
                  {@render authorizationFeedback()}
                {/if}
              </li>
            {/each}
          </ul>
        {:else}
          <p class="border-t border-border px-4 py-3 text-sm text-muted-foreground">No {provider.name} mailboxes added.</p>
        {/if}
        {#if adding && authorizationMessage}
          <div class="border-t border-border p-3">{@render authorizationFeedback()}</div>
        {/if}
      </section>
    {/each}
  {/if}
</section>

<Dialog.Root open={mailboxToRemove !== null} onOpenChange={(open) => { if (!open && !removing) mailboxToRemove = null; }}>
  <Dialog.Content showCloseButton={!removing}>
    <Dialog.Header>
      <Dialog.Title>Remove mailbox?</Dialog.Title>
      <Dialog.Description>
        {#if mailboxToRemove?.email}<span class="break-all">{mailboxToRemove.email}</span> will be disconnected from Mailbit.{/if}
        Your email stays with your provider. Mailbit clears this mailbox’s rules, categorization, and search index.
      </Dialog.Description>
    </Dialog.Header>
    {#if removalError}<p role="alert" class="text-sm text-destructive">{removalError}</p>{/if}
    <Dialog.Footer>
      <Button variant="outline" disabled={removing} onclick={() => { mailboxToRemove = null; }}>Cancel</Button>
      <Button variant="destructive" disabled={busyWithMailbox} onclick={removeMailbox}>
        {removing ? "Removing…" : "Remove mailbox"}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
