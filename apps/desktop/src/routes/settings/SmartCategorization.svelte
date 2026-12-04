<script lang="ts">
  import { onMount } from "svelte";
  import { request } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import * as Item from "$lib/components/ui/item";
  import { applyCategories, categorizationRequest, categoryDefinitions, isValidProposal, proposeCategories, proposalError, type CategorizationProgress, type CategoryProposal } from "$lib/settings/categorization";

  type Mailbox = { id: string; provider: "google" | "microsoft"; connected: boolean };
  type Row = Mailbox & {
    progress?: CategorizationProgress;
    busy?: "loading" | "enabling" | "stopping" | "generating" | "applying";
    error?: string;
    notice?: string;
    prompt: string;
    review?: CategoryProposal;
    reviewVersion?: number;
    requiresRefresh?: boolean;
  };

  const lifetime = new AbortController();
  let rows = $state<Row[]>([]);
  let loading = $state(true);
  let error = $state("");
  let stopRow = $state<Row | null>(null);
  let applyRow = $state<Row | null>(null);

  function signal(timeout = 30_000) {
    return AbortSignal.any([lifetime.signal, AbortSignal.timeout(timeout)]);
  }

  async function loadMailboxes() {
    loading = true;
    error = "";
    try {
      const { mailboxes } = await request<{ mailboxes: Mailbox[] }>("/v1/mailboxes", { signal: signal() });
      if (lifetime.signal.aborted) return;
      rows = mailboxes.map((mailbox) => ({ ...mailbox, prompt: "" }));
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
      if (!lifetime.signal.aborted) {
        row.progress = progress;
        row.requiresRefresh = false;
      }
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

  async function generateProposal(row: Row) {
    if (row.busy || row.review || !row.prompt.trim() || !row.progress?.taxonomy) return;
    const version = row.progress.taxonomy.version;
    row.busy = "generating";
    row.error = undefined;
    row.notice = undefined;
    try {
      const proposal = await proposeCategories(request, row.id, row.prompt.trim(), signal(120_000));
      if (lifetime.signal.aborted) return;
      if (!isValidProposal(proposal)) {
        throw new Error("The server returned an invalid proposal.");
      }
      row.review = proposal;
      row.reviewVersion = version;
    } catch (cause) {
      if (!lifetime.signal.aborted) row.error = `Could not generate categories. ${cause instanceof Error ? cause.message : "Try again."}`;
    } finally {
      if (!lifetime.signal.aborted) row.busy = undefined;
    }
  }

  async function applyProposal(row: Row) {
    if (row.busy || row.requiresRefresh || !row.review || row.reviewVersion === undefined ||
      row.reviewVersion !== row.progress?.taxonomy?.version || proposalError(row.review)) return;
    applyRow = null;
    row.busy = "applying";
    row.error = undefined;
    row.notice = undefined;
    try {
      await applyCategories(request, row.id, row.review, row.reviewVersion, signal(120_000));
      if (lifetime.signal.aborted) return;
      row.review = undefined;
      row.reviewVersion = undefined;
      row.notice = "Categories applied. Reclassification is in progress.";
      try {
        row.progress = await categorizationRequest(request, row.id, "GET", signal());
      } catch {
        if (!lifetime.signal.aborted) {
          row.progress = undefined;
          row.error = "Categories were applied, but status could not be refreshed. Refresh status to check.";
        }
      }
    } catch (cause) {
      if (!lifetime.signal.aborted) {
        row.requiresRefresh = true;
        row.error = `Could not confirm categories were applied. Refresh status before retrying. Your review is preserved. ${cause instanceof Error ? cause.message : "Try again."}`;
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
      <p class="mt-2 text-sm font-medium">Default categories</p>
      <div class="grid gap-2 sm:grid-cols-2" aria-label="Default categories">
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
              {row.busy === "enabling" ? "Enabling…" : row.busy === "stopping" ? "Stopping…" : row.busy === "generating" ? "Generating preview…" : row.busy === "applying" ? "Applying categories…" : "Loading status…"}
            {/if}
            {#if row.progress}
              <p>{row.progress.enabled ? "Enabled" : "Not enabled"}</p>
              <p>{row.progress.completed} completed · {row.progress.pending} pending · {row.progress.failed} failed</p>
            {/if}
          </div>
          {#if row.error}
            <p class="text-sm text-destructive" role="alert">{row.error}</p>
          {/if}
          {#if row.notice}
            <p class="text-sm" role="status">{row.notice}</p>
          {/if}
          {#if row.progress?.taxonomy}
            <div class="mt-2 space-y-3">
              <div>
                <p class="text-sm font-medium">Active categories</p>
                {#if row.progress.taxonomy.prompt}
                  <p class="text-sm text-muted-foreground">Instructions: {row.progress.taxonomy.prompt}</p>
                {/if}
                <ul class="mt-1 space-y-1 text-sm text-muted-foreground">
                  {#each row.progress.taxonomy.categories as category (category.id)}
                    <li><span class="font-medium text-foreground">{category.name}</span> — {category.description}</li>
                  {/each}
                </ul>
              </div>
              <div class="space-y-2">
                <label for={`category-prompt-${row.id}`} class="block text-sm font-medium">Describe how to organize this mailbox</label>
                <textarea id={`category-prompt-${row.id}`} bind:value={row.prompt} disabled={!!row.busy || !!row.review || !row.connected} rows="3" maxlength="2000" placeholder="For example: separate client projects, invoices, and team updates" class="w-full rounded-md border bg-background p-2 text-sm"></textarea>
                <Button size="sm" variant="outline" disabled={!!row.busy || !!row.review || !row.connected || !row.prompt.trim()} onclick={() => generateProposal(row)}>Generate preview</Button>
              </div>
              {#if row.review}
                <div class="space-y-3 rounded-md border p-3">
                  <div>
                    <p class="text-sm font-medium">Review proposed categories</p>
                    <p class="text-sm text-muted-foreground">Instructions: {row.review.prompt}</p>
                  </div>
                  {#each row.review.categories as category, index (category.id)}
                    <div class="grid gap-2">
                      <label class="text-sm font-medium" for={`category-name-${row.id}-${index}`}>Category {index + 1} name</label>
                      <input id={`category-name-${row.id}-${index}`} bind:value={category.name} disabled={!!row.busy} maxlength="80" class="w-full rounded-md border bg-background p-2 text-sm" />
                      <label class="text-sm font-medium" for={`category-description-${row.id}-${index}`}>Description</label>
                      <textarea id={`category-description-${row.id}-${index}`} bind:value={category.description} disabled={!!row.busy} rows="2" maxlength="300" class="w-full rounded-md border bg-background p-2 text-sm"></textarea>
                    </div>
                  {/each}
                  {#if proposalError(row.review)}
                    <p class="text-sm text-destructive">{proposalError(row.review)}</p>
                  {/if}
                  {#if row.reviewVersion !== row.progress.taxonomy.version}
                    <p class="text-sm text-destructive">The active categories changed. Clear this preview and generate a new one.</p>
                  {/if}
                  <div class="flex flex-wrap gap-2">
                    <Button size="sm" disabled={!!row.busy || row.requiresRefresh || !!proposalError(row.review) || row.reviewVersion !== row.progress.taxonomy.version} onclick={() => applyRow = row}>Apply categories</Button>
                    <Button size="sm" variant="outline" disabled={!!row.busy} onclick={() => { row.review = undefined; row.reviewVersion = undefined; }}>Clear preview</Button>
                  </div>
                </div>
              {/if}
            </div>
          {:else if row.progress}
            <p class="text-sm text-muted-foreground">Custom categories are unavailable until the server supports taxonomy.</p>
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

<Dialog.Root open={applyRow !== null} onOpenChange={(open) => { if (!open) applyRow = null; }}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Apply these categories?</Dialog.Title>
      <Dialog.Description>
        This enables categorization, activates the new categories, and reclassifies up to 200 recent inbox messages for mailbox {applyRow?.id}.
        Previous manual corrections are not carried forward. Your source mailbox will not be changed.
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      <Button variant="outline" onclick={() => applyRow = null}>Cancel</Button>
      <Button onclick={() => { if (applyRow) void applyProposal(applyRow); }}>Apply and reclassify</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
