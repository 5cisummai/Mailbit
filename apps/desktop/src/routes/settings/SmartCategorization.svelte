<script lang="ts">
  import { onMount } from "svelte";
  import { request } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import * as Item from "$lib/components/ui/item";
  import * as Tooltip from "$lib/components/ui/tooltip";
  import { Check, Info, LoaderCircle } from "@lucide/svelte";
  import { applyCategories, categorizationRequest, categoryCreationVersion, clearCategorizationResults, isValidProposal, proposeCategories, proposalError, type CategorizationProgress, type CategoryProposal } from "$lib/settings/categorization";

  type Mailbox = { id: string; email: string | null; provider: "google" | "microsoft"; connected: boolean };
  type Row = Mailbox & {
    progress?: CategorizationProgress;
    busy?: "loading" | "enabling" | "stopping" | "clearing" | "generating" | "applying";
    error?: string;
    notice?: string;
    prompt: string;
    review?: CategoryProposal;
    reviewVersion?: number;
    requiresRefresh?: boolean;
    refreshing?: boolean;
  };

  const lifetime = new AbortController();
  let rows = $state<Row[]>([]);
  let loading = $state(true);
  let error = $state("");
  let clearRow = $state<Row | null>(null);
  let stopRow = $state<Row | null>(null);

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

  async function updateProgress(row: Row, enable = false, background = false) {
    if (row.busy || row.refreshing || (enable && (!row.connected || row.progress?.enabled !== false))) return;
    row.refreshing = true;
    if (!background) row.busy = enable ? "enabling" : "loading";
    if (!background) row.error = undefined;
    try {
      const progress = await categorizationRequest(request, row.id, enable ? "POST" : "GET", signal());
      if (!lifetime.signal.aborted && (!background || (!row.busy && !row.review))) {
        row.progress = progress;
        row.requiresRefresh = false;
      }
    } catch (cause) {
      if (!lifetime.signal.aborted && !background) {
        if (enable) row.progress = undefined;
        const detail = cause instanceof Error ? cause.message : "Try again.";
        row.error = `${enable ? "Could not confirm enablement. Refresh status to check." : "Could not load status."} ${detail}`;
      }
    } finally {
      if (!lifetime.signal.aborted) {
        row.refreshing = false;
        if (!background) row.busy = undefined;
      }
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

  async function clearResults(row: Row) {
    if (row.busy) return;
    clearRow = null;
    row.busy = "clearing";
    row.error = undefined;
    row.notice = undefined;
    try {
      const progress = await clearCategorizationResults(request, row.id, signal());
      if (lifetime.signal.aborted) return;
      row.progress = progress;
      row.review = undefined;
      row.reviewVersion = undefined;
      row.requiresRefresh = false;
      row.notice = "Categorization data cleared. Turn on categorization to start a new backfill.";
    } catch (cause) {
      if (lifetime.signal.aborted) return;
      row.progress = undefined;
      row.error = cause instanceof Error ? cause.message : "Could not clear categorization data.";
    } finally {
      if (!lifetime.signal.aborted) row.busy = undefined;
    }
  }

  async function generateProposal(row: Row) {
    if (row.busy || row.review || !row.prompt.trim() || !row.progress?.taxonomy) return;
    const version = categoryCreationVersion(row.progress);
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
      row.reviewVersion !== categoryCreationVersion(row.progress) || proposalError(row.review)) return;
    row.busy = "applying";
    row.error = undefined;
    row.notice = undefined;
    try {
      await applyCategories(request, row.id, row.review, row.reviewVersion, signal(120_000));
      if (lifetime.signal.aborted) return;
      row.review = undefined;
      row.reviewVersion = undefined;
      row.notice = "View saved. Find it in the mailbox Views menu.";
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
    const timer = window.setInterval(() => {
      for (const row of rows) {
        if (row.progress?.enabled && !row.busy && !row.error && !row.review) void updateProgress(row, false, true);
      }
    }, 10_000);
    return () => { window.clearInterval(timer); lifetime.abort(); };
  });
</script>

<Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
  <Item.Root size="sm" role="listitem" class="rounded-none">
    <Item.Content>
      <Item.Title>
        Smart categorization
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <button {...props} type="button" class="text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2" aria-label="How smart categorization works"><Info class="size-4" /></button>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content class="max-w-64">
            The AI classifier uses the sender, subject, and a short preview. It starts with up to 200 recent inbox messages.
          </Tooltip.Content>
        </Tooltip.Root>
      </Item.Title>
      <Item.Description>Automatically organize your inbox into categories.</Item.Description>
    </Item.Content>
  </Item.Root>
  <Item.Separator />

  {#if loading}
    <p class="px-4 py-3 text-sm text-muted-foreground" role="status">Loading mailboxes…</p>
  {:else if error}
    <div class="flex items-center justify-between gap-3 px-4 py-3">
      <p class="text-sm text-destructive" role="alert">Could not load mailboxes.</p>
      <Button size="sm" variant="outline" onclick={loadMailboxes}>Retry</Button>
    </div>
  {:else if rows.length === 0}
    <div class="px-4 py-3">
      <p class="text-sm font-medium">No mailboxes connected</p>
      <a href="/settings?section=account" class="mt-2 inline-block text-sm underline underline-offset-4">Go to Account</a>
    </div>
  {:else}
    {#each rows as row, index (row.id)}
      {@const provider = row.provider === "google" ? "Gmail" : "Outlook"}
      {@const label = row.email || provider}
      {@const progress = row.progress}
      {@const total = progress ? progress.completed + progress.pending + progress.failed : 0}
      {@const reconnect = progress?.syncError === "reconnect" || progress?.discovery?.error === "reconnect"}
      {#if index > 0}<Item.Separator />{/if}
      <section class="px-4 py-3" aria-label={`Smart categorization for ${label}`}>
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="flex min-w-0 items-center gap-3">
            <div class="min-w-0">
              <h2 class="truncate text-sm font-medium">{label}</h2>
              <p class="text-xs text-muted-foreground">{provider}</p>
            </div>
          </div>
          <span class="text-sm text-muted-foreground">{progress?.enabled ? "On" : progress ? "Off" : "Checking…"}</span>
        </div>

        <div class="mt-4 flex items-center gap-3" role="status">
          {#if row.busy === "loading" || row.busy === "enabling" || row.busy === "stopping"}
            <LoaderCircle class="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
            <span class="text-sm text-muted-foreground">{row.busy === "enabling" ? "Turning on…" : row.busy === "stopping" ? "Turning off…" : "Checking status…"}</span>
          {:else if !row.connected}
            <span class="text-sm text-muted-foreground">Connect this mailbox to get started.</span>
          {:else if progress?.enabled && reconnect}
            <span class="text-sm text-destructive">Reconnect this mailbox to continue.</span>
          {:else if progress?.enabled && (progress.syncError || progress.discovery?.error)}
            <span class="text-sm text-muted-foreground">Couldn't update. Mailbit will retry.</span>
          {:else if progress?.enabled && progress.discovery && !progress.discovery.done}
            <LoaderCircle class="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
            <span class="text-sm text-muted-foreground">Finding messages…</span>
          {:else if progress?.enabled && progress.pending > 0 && total > 0 && progress.discovery?.done}
            <svg class="size-10 shrink-0 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
              <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" class="text-muted" stroke-width="3" />
              <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" class="text-primary" stroke-width="3" stroke-linecap="round" pathLength="100" stroke-dasharray={`${Math.min(100, progress.completed / total * 100)} 100`} />
            </svg>
            <div><p class="text-sm font-medium">{progress.completed} / {total}</p><p class="text-xs text-muted-foreground">Organizing messages</p></div>
          {:else if progress?.enabled && progress.failed > 0}
            <span class="text-sm text-destructive">Some messages couldn't be organized.</span>
          {:else if progress?.enabled && progress.pending > 0}
            <LoaderCircle class="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
            <span class="text-sm text-muted-foreground">Organizing messages…</span>
          {:else if progress?.enabled}
            <Check class="size-5 text-primary" aria-hidden="true" />
            <span class="text-sm">Up to date</span>
          {:else if progress}
            <span class="text-sm text-muted-foreground">Turn on to organize this mailbox.</span>
          {/if}
        </div>

        {#if row.error}
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <p class="text-sm text-destructive" role="alert">{row.error}</p>
            <Button size="sm" variant="outline" disabled={!!row.busy} onclick={() => updateProgress(row)}>Refresh status</Button>
          </div>
        {/if}
        {#if row.notice}<p class="mt-3 text-sm" role="status">{row.notice}</p>{/if}

        {#if progress?.enabled && progress.taxonomy}
          <div class="mt-4 flex flex-wrap gap-1.5" aria-label="Active categories">
            {#each progress.taxonomy.categories as category (category.id)}
              <span class="rounded-full bg-muted px-2.5 py-1 text-xs">{category.name}</span>
            {/each}
          </div>
          <details class="mt-4 border-t border-border pt-3">
            <summary class="w-fit cursor-pointer text-sm font-medium">Manage categories</summary>
            <div class="mt-4 flex flex-col gap-4">
              <div class="flex flex-col gap-2">
                {#each progress.taxonomy.categories as category (category.id)}
                  <div class="rounded-lg bg-muted/50 px-3 py-2">
                    <p class="text-sm font-medium">{category.name}</p>
                    <p class="text-xs text-muted-foreground">{category.description}</p>
                  </div>
                {/each}
              </div>
              <div class="flex flex-col gap-2">
                <label for={`category-prompt-${row.id}`} class="text-sm font-medium">Create a custom view</label>
                <textarea id={`category-prompt-${row.id}`} bind:value={row.prompt} disabled={!!row.busy || !!row.review || !row.connected} rows="3" maxlength="2000" placeholder="For example: separate client projects, invoices, and team updates" class="w-full rounded-md border bg-background p-2 text-sm"></textarea>
                <Button size="sm" variant="outline" class="self-start" disabled={!!row.busy || !!row.review || !row.connected || !row.prompt.trim()} onclick={() => generateProposal(row)}>{row.busy === "generating" ? "Generating…" : "Generate preview"}</Button>
              </div>
              {#if row.review}
                <div class="flex flex-col gap-3 rounded-lg border p-3">
                  <p class="text-sm font-medium">Review categories</p>
                  {#each row.review.categories as category, index (category.id)}
                    <div class="flex flex-col gap-2 rounded-md bg-muted/50 p-3">
                      <label class="text-xs font-medium" for={`category-name-${row.id}-${index}`}>Name</label>
                      <input id={`category-name-${row.id}-${index}`} bind:value={category.name} disabled={!!row.busy} maxlength="80" class="w-full rounded-md border bg-background p-2 text-sm" />
                      <label class="text-xs font-medium" for={`category-description-${row.id}-${index}`}>Description</label>
                      <textarea id={`category-description-${row.id}-${index}`} bind:value={category.description} disabled={!!row.busy} rows="2" maxlength="300" class="w-full rounded-md border bg-background p-2 text-sm"></textarea>
                    </div>
                  {/each}
                  {#if proposalError(row.review)}<p class="text-sm text-destructive">{proposalError(row.review)}</p>{/if}
                  {#if row.reviewVersion !== categoryCreationVersion(row.progress)}<p class="text-sm text-destructive">Categories changed. Clear this preview and generate a new one.</p>{/if}
                  <div class="flex flex-wrap gap-2">
                    <Button size="sm" disabled={!!row.busy || row.requiresRefresh || !!proposalError(row.review) || row.reviewVersion !== categoryCreationVersion(row.progress)} onclick={() => applyProposal(row)}>{row.busy === "applying" ? "Saving…" : "Save view"}</Button>
                    <Button size="sm" variant="outline" disabled={!!row.busy} onclick={() => { row.review = undefined; row.reviewVersion = undefined; }}>Clear preview</Button>
                  </div>
                </div>
              {/if}
            </div>
          </details>
        {/if}
        <div class="mt-4 flex flex-wrap gap-2">
          {#if row.connected && progress?.enabled === false}
            <Button size="sm" disabled={!!row.busy || !!row.refreshing} aria-label={`Turn on categorization for ${label}`} onclick={() => updateProgress(row, true)}>Turn on</Button>
          {:else if progress?.enabled}
            <Button size="sm" variant="outline" disabled={!!row.busy} aria-label={`Turn off categorization for ${label}`} onclick={() => stopRow = row}>Turn off</Button>
          {/if}
          {#if !row.connected || reconnect}<a href="/settings?section=account" class="inline-flex items-center text-sm underline underline-offset-4">Account settings</a>{/if}
        </div>
        {#if progress}
          <details class="mt-4 text-sm">
            <summary class="cursor-pointer text-muted-foreground">Debug options</summary>
            <div class="mt-2 flex flex-wrap items-center gap-3">
              <span class="text-muted-foreground">Current view · {progress.completed} categorized · {progress.pending} pending · {progress.failed} failed</span>
              <Button size="sm" variant="outline" disabled={!!row.busy} onclick={() => clearRow = row}>
                {row.busy === "clearing" ? "Clearing…" : "Clear categorization data"}
              </Button>
            </div>
          </details>
        {/if}
      </section>
    {/each}
  {/if}
</Item.Group>

<Dialog.Root open={stopRow !== null} onOpenChange={(open) => { if (!open) stopRow = null; }}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Turn off smart categorization?</Dialog.Title>
      <Dialog.Description>
        Stop organizing {stopRow?.email || "this mailbox"}? Pending work will be removed. Existing categories will remain.
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      <Button variant="outline" onclick={() => stopRow = null}>Cancel</Button>
      <Button variant="destructive" onclick={() => { if (stopRow) void stopCategorization(stopRow); }}>Turn off</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root open={clearRow !== null} onOpenChange={(open) => { if (!open) clearRow = null; }}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Clear categorization data?</Dialog.Title>
      <Dialog.Description>
        This turns off categorization for {clearRow?.email || "this mailbox"} and clears assigned categories, manual corrections, and pending work across all views. Saved views and email are kept.
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      <Button variant="outline" onclick={() => clearRow = null}>Cancel</Button>
      <Button variant="destructive" onclick={() => { if (clearRow) void clearResults(clearRow); }}>Clear data</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
