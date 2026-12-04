<script lang="ts">
  import { onMount } from "svelte";
  import { request } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import * as Item from "$lib/components/ui/item";
  import { categorizationRequest, categoryDefinitions, type CategorizationProgress } from "$lib/settings/categorization";

  type Mailbox = { id: string; provider: "google" | "microsoft"; connected: boolean };
  type Row = Mailbox & { progress?: CategorizationProgress; busy?: "loading" | "enabling" | "stopping"; error?: string };

  const lifetime = new AbortController();
  let rows = $state<Row[]>([]);
  let loading = $state(true);
  let error = $state("");
  let stopRow = $state<Row | null>(null);

  function signal() {
    return AbortSignal.any([lifetime.signal, AbortSignal.timeout(30_000)]);
  }

  async function loadMailboxes() {
    loading = true;
    error = "";
    try {
      const { mailboxes } = await request<{ mailboxes: Mailbox[] }>("/v1/mailboxes", { signal: signal() });
      if (lifetime.signal.aborted) return;
      rows = mailboxes.map((mailbox) => ({ ...mailbox }));
      for (const row of rows) void updateProgress(row);
    } catch (cause) {
      if (!lifetime.signal.aborted) error = cause instanceof Error ? cause.message : "Could not load mailboxes.";
    } finally {
      if (!lifetime.signal.aborted) loading = false;
    }
  }

  async function updateProgress(row: Row, enable = false) {
    if (row.busy || (enable && (!row.connected || row.progress?.enabled !== false))) return;
    row.busy = enable ? "enabling" : "loading";
    row.error = undefined;
    try {
      const progress = await categorizationRequest(request, row.id, enable ? "POST" : "GET", signal());
      if (!lifetime.signal.aborted) row.progress = progress;
    } catch (cause) {
      if (!lifetime.signal.aborted) {
        if (enable) row.progress = undefined;
        const detail = cause instanceof Error ? cause.message : "Try again.";
        row.error = `${enable ? "Could not confirm enablement. Refresh status to check." : "Could not load status."} ${detail}`;
      }
    } finally {
      if (!lifetime.signal.aborted) row.busy = undefined;
    }
  }

  async function stopCategorization(row: Row) {
    if (row.busy || !row.progress?.enabled) return;
    stopRow = null;
    row.busy = "stopping";
    row.error = undefined;
    try {
      const progress = await categorizationRequest(request, row.id, "DELETE", signal());
      if (!lifetime.signal.aborted) row.progress = progress;
    } catch (cause) {
      if (!lifetime.signal.aborted) {
        row.progress = undefined;
        const detail = cause instanceof Error ? cause.message : "Try again.";
        row.error = `Could not confirm categorization was stopped. Refresh status to check. ${detail}`;
      }
    } finally {
      if (!lifetime.signal.aborted) row.busy = undefined;
    }
  }

  onMount(() => {
    void loadMailboxes();
    return () => lifetime.abort();
  });
</script>

<Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
  <Item.Root size="sm" role="listitem" class="rounded-none">
    <Item.Content>
      <Item.Title>Smart categorization</Item.Title>
      <Item.Description class="line-clamp-none">
        Enable separately for each mailbox. Mailbit categorizes up to 200 recent inbox messages to start, without changing your source mailbox.
      </Item.Description>
      <Item.Description class="line-clamp-none">
        The AI classifier receives the sender, subject, and a short preview, not full messages or attachments. Mailbit requires zero data retention and no prompt training from the classifier.
      </Item.Description>
      <div class="mt-2 grid gap-2 sm:grid-cols-2" aria-label="Categories">
        {#each categoryDefinitions as category (category.name)}
          <div class="rounded-md bg-muted/50 p-2 text-sm">
            <p class="font-medium">{category.name}</p>
            <p class="text-muted-foreground">{category.description}</p>
          </div>
        {/each}
      </div>
    </Item.Content>
  </Item.Root>
  {#if loading || error || rows.length === 0}
    <Item.Separator />
    <Item.Root size="sm" role="listitem" class="rounded-none">
      <Item.Content class="text-muted-foreground">
        {#if loading}
          <p role="status">Loading mailboxes…</p>
        {:else if error}
          <p role="alert">{error}</p>
        {:else}
          <p>No mailboxes are available.</p>
        {/if}
      </Item.Content>
      {#if error}
        <Item.Actions>
          <Button size="sm" variant="outline" onclick={loadMailboxes}>Retry</Button>
        </Item.Actions>
      {/if}
    </Item.Root>
  {:else}
    {#each rows as row (row.id)}
      {@const provider = row.provider === "google" ? "Gmail" : "Outlook"}
      {@const label = `${provider} mailbox ${row.id}`}
      <Item.Separator />
      <Item.Root size="sm" role="listitem" class="rounded-none">
        <Item.Content class="min-w-0 gap-1">
          <Item.Title>{provider}</Item.Title>
          <Item.Description class="break-all">Mailbox ID: {row.id}</Item.Description>
          {#if !row.connected}
            <Item.Description>Connect mail access before enabling.</Item.Description>
          {/if}
          <div class="text-sm text-muted-foreground" role="status">
            {#if row.busy}
              {row.busy === "enabling" ? "Enabling…" : row.busy === "stopping" ? "Stopping…" : "Loading status…"}
            {/if}
            {#if row.progress}
              <p>{row.progress.enabled ? "Enabled" : "Not enabled"}</p>
              <p>{row.progress.completed} completed · {row.progress.pending} pending · {row.progress.failed} failed</p>
            {/if}
          </div>
          {#if row.error}
            <p class="text-sm text-destructive" role="alert">{row.error}</p>
          {/if}
        </Item.Content>
        <Item.Actions>
          {#if row.connected && row.progress?.enabled === false}
            <Button size="sm" disabled={!!row.busy} aria-label={`Enable categorization for ${label}`} onclick={() => updateProgress(row, true)}>Enable</Button>
          {/if}
          {#if row.progress?.enabled}
            <Button size="sm" variant="destructive" disabled={!!row.busy} aria-label={`Stop categorization for ${label}`} onclick={() => stopRow = row}>Stop</Button>
          {/if}
          <Button size="sm" variant="outline" disabled={!!row.busy} aria-label={`Refresh status for ${label}`} onclick={() => updateProgress(row)}>Refresh</Button>
        </Item.Actions>
      </Item.Root>
    {/each}
  {/if}
</Item.Group>

<Dialog.Root open={stopRow !== null} onOpenChange={(open) => { if (!open) stopRow = null; }}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Stop smart categorization?</Dialog.Title>
      <Dialog.Description>
        This stops categorization for {stopRow?.provider === "google" ? "Gmail" : "Outlook"} mailbox {stopRow?.id}
        and deletes its pending and failed work. Completed categories remain, and your source mailbox is not changed.
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      <Button variant="outline" onclick={() => stopRow = null}>Cancel</Button>
      <Button variant="destructive" onclick={() => { if (stopRow) void stopCategorization(stopRow); }}>Stop and delete work</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
