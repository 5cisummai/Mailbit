<script lang="ts">
  import { onMount } from "svelte";
  import { isTauri } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { apiOrigin, getSessionToken, invalidateMailboxAccounts, request } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import * as Item from "$lib/components/ui/item";
  import { accountDetails, authorizeProvider, loadAccounts, type Mailbox, type Permission, type Provider } from "$lib/settings/accounts";

  const lifetime = new AbortController();
  let mailboxes = $state<Mailbox[]>([]);
  let loading = $state(true);
  let error = $state("");
  let permission = $state<Permission>("read");
  let authorizing = $state(false);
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

  async function authorize(provider: Provider) {
    if (authorizing) return;
    authorizing = true;
    authorizationError = false;
    authorizationMessage = "Complete authorization in your browser.";
    try {
      await authorizeProvider(provider, permission, {
        request, getToken: getSessionToken, apiOrigin, openWindow: openAuthorizationWindow, signal: lifetime.signal,
      });
      invalidateMailboxAccounts();
      if (lifetime.signal.aborted) return;
      authorizationMessage = "Authorization completed. Check the saved permissions below.";
      await refresh();
    } catch (cause) {
      if (!lifetime.signal.aborted) {
        authorizationError = true;
        authorizationMessage = cause instanceof Error && cause.message ? cause.message : "Authorization failed. Try again.";
      }
    } finally {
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
    void refresh();
    return () => lifetime.abort();
  });
</script>

<Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
  <Item.Root size="sm" role="listitem" class="rounded-none">
    <Item.Content>
      <Item.Title>Mailboxes</Item.Title>
      <Item.Description class="line-clamp-none">
        Access shown is based on saved permissions and does not verify the current connection to your provider.
      </Item.Description>
    </Item.Content>
  </Item.Root>
  <Item.Separator />
  <Item.Root size="sm" role="listitem" class="rounded-none">
    <Item.Content class="gap-2">
      <Item.Title>Connect or update provider access</Item.Title>
      <Item.Description class="line-clamp-none">
        Choose the account in your browser. The provider account must use the same email as your Mailbit sign-in.
        This flow cannot target a specific mailbox; check the saved permissions afterwards.
      </Item.Description>
      <label for="mailbox-permission" class="text-sm">Permission to request</label>
      <select id="mailbox-permission" bind:value={permission} disabled={authorizing} class="w-fit rounded-md border border-input bg-background px-2 py-1 text-sm">
        <option value="read">Read mail</option>
        <option value="modify">Modify mail</option>
        <option value="send">Send mail</option>
      </select>
      <div class="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={authorizing} onclick={() => authorize("google")}>Continue with Google</Button>
        <Button size="sm" variant="outline" disabled={authorizing} onclick={() => authorize("microsoft")}>Continue with Microsoft</Button>
      </div>
      {#if authorizationMessage}
        <p class={["text-sm", { "text-destructive": authorizationError }]} role={authorizationError ? "alert" : "status"}>{authorizationMessage}</p>
      {/if}
    </Item.Content>
  </Item.Root>
  <Item.Separator />
  {#if loading}
    <Item.Root size="sm" role="listitem" class="rounded-none">
      <Item.Content><p class="text-sm text-muted-foreground" role="status">Loading mailboxes…</p></Item.Content>
    </Item.Root>
  {:else if error}
    <Item.Root size="sm" role="listitem" class="rounded-none">
      <Item.Content><p class="text-sm text-destructive" role="alert">Could not load mailboxes. {error}</p></Item.Content>
      <Item.Actions><Button size="sm" variant="outline" onclick={refresh}>Retry</Button></Item.Actions>
    </Item.Root>
  {:else if mailboxes.length === 0}
    <Item.Root size="sm" role="listitem" class="rounded-none">
      <Item.Content><p class="text-sm text-muted-foreground">No mailboxes found.</p></Item.Content>
    </Item.Root>
  {:else}
    {#each mailboxes as mailbox, index (mailbox.id)}
      {@const details = accountDetails(mailbox)}
      {#if index > 0}<Item.Separator />{/if}
      <Item.Root size="sm" role="listitem" class="rounded-none">
        <Item.Content class="min-w-0 gap-1">
          <Item.Title>{details.provider}</Item.Title>
          <Item.Description class="line-clamp-none break-all">{details.identity}</Item.Description>
          <p class="text-sm text-muted-foreground">{details.read} · {details.modify} · {details.send}</p>
        </Item.Content>
      </Item.Root>
    {/each}
  {/if}
</Item.Group>
