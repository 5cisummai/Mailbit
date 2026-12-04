<script lang="ts">
  import { onMount, tick } from "svelte";
  import { request } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import { proposalError } from "$lib/settings/categorization";
  import { createAiFilter, initialAiFilterState } from "./ai-filter";

  let { mailboxId, mailboxLabel, onclose, onapplied }: {
    mailboxId: string;
    mailboxLabel: string;
    onclose: () => void;
    onapplied: (mailboxId: string, previousVersion: number, confirmed: boolean) => void;
  } = $props();

  let data = $state(initialAiFilterState());
  let confirming = $state(false);
  let workflow: ReturnType<typeof createAiFilter>;
  const invalidReview = $derived(data.review ? proposalError(data.review) : "");
  const staleReview = $derived(!!data.review && data.reviewVersion !== data.progress?.taxonomy?.version);

  onMount(() => {
    workflow = createAiFilter(request, mailboxId, () => data, (next) => data = next, onapplied);
    void workflow.refresh();
    return workflow.dispose;
  });

  function close(open: boolean) {
    if (!open && data.busy !== "applying") onclose();
  }

  async function showConfirmation(show: boolean) {
    confirming = show;
    await tick();
    document.getElementById(show ? "ai-filter-back" : "ai-filter-apply")?.focus();
  }
</script>

<Dialog.Root open={true} onOpenChange={close}>
  <Dialog.Content class="max-h-[90vh] overflow-y-auto sm:max-w-xl" showCloseButton={data.busy !== "applying"}>
    <Dialog.Header>
      <Dialog.Title>{confirming ? "Apply categories?" : "AI categories"}</Dialog.Title>
      <Dialog.Description>
        {#if confirming}
          This replaces existing categories for {mailboxLabel}, enables categorization, and reclassifies up to 200 recent inbox messages. Previous corrections won't carry over.
        {:else}
          Create categories for {mailboxLabel}.
        {/if}
      </Dialog.Description>
    </Dialog.Header>

    {#if confirming}
      <Dialog.Footer>
        <Button id="ai-filter-back" variant="outline" onclick={() => showConfirmation(false)}>Back</Button>
        <Button onclick={() => { confirming = false; void workflow.apply(); }}>Apply categories</Button>
      </Dialog.Footer>
    {:else}
      <div class="space-y-4">
        <p class="text-sm text-muted-foreground">
          Your instructions and sender, subject, and short preview from up to 30 recent inbox emails are sent to the AI provider.
        </p>
        {#if data.busy}
          <p role="status" class="text-sm text-muted-foreground">
            {data.busy === "loading" ? "Loading category status…" : data.busy === "generating" ? "Generating preview…" : "Applying categories…"}
          </p>
        {/if}
        {#if data.error}<p role="alert" class="text-sm text-destructive">{data.error}</p>{/if}
        {#if data.notice}<p role="status" class="text-sm">{data.notice}</p>{/if}
        {#if data.progress?.taxonomy}
          <div>
            <p class="text-sm font-medium">Current categories</p>
            <p class="text-sm text-muted-foreground">{data.progress.taxonomy.categories.map((category) => category.name).join(", ")}</p>
          </div>
          <div class="space-y-2">
            <label for="ai-filter-prompt" class="block text-sm font-medium">How should emails be organized?</label>
            <textarea id="ai-filter-prompt" bind:value={data.prompt} disabled={!!data.busy || !!data.review} rows="3" maxlength="2000" placeholder="For example: clients, invoices, and team updates" class="w-full rounded-md border bg-background p-2 text-sm"></textarea>
            <Button size="sm" variant="outline" disabled={!!data.busy || !!data.review || data.requiresRefresh || !data.prompt.trim()} onclick={() => workflow.generate()}>Preview</Button>
          </div>
        {/if}
        {#if data.review}
          <div class="space-y-3 rounded-md border p-3">
            <div>
              <p class="text-sm font-medium">Proposed categories</p>
              <p class="text-sm text-muted-foreground">Instructions: {data.review.prompt}</p>
            </div>
            {#each data.review.categories as category, index (category.id)}
              <div class="grid gap-2">
                <label class="text-sm font-medium" for={`ai-filter-name-${index}`}>Category {index + 1} name</label>
                <input id={`ai-filter-name-${index}`} bind:value={category.name} disabled={!!data.busy} maxlength="80" class="w-full rounded-md border bg-background p-2 text-sm" />
                <label class="text-sm font-medium" for={`ai-filter-description-${index}`}>Description</label>
                <textarea id={`ai-filter-description-${index}`} bind:value={category.description} disabled={!!data.busy} rows="2" maxlength="300" class="w-full rounded-md border bg-background p-2 text-sm"></textarea>
              </div>
            {/each}
            {#if invalidReview}<p class="text-sm text-destructive" role="alert">{invalidReview}</p>{/if}
            {#if staleReview && !data.requiresRefresh}
              <p class="text-sm text-destructive" role="alert">Categories changed. Clear and regenerate the preview.</p>
            {/if}
            <div class="flex flex-wrap gap-2">
              <Button id="ai-filter-apply" size="sm" disabled={!!data.busy || data.requiresRefresh || !!invalidReview || staleReview} onclick={() => showConfirmation(true)}>Apply categories</Button>
              <Button size="sm" variant="outline" disabled={!!data.busy} onclick={() => { data.review = undefined; data.reviewVersion = undefined; }}>Clear preview</Button>
            </div>
          </div>
        {/if}
        {#if data.requiresRefresh}
          <Button size="sm" variant="outline" disabled={!!data.busy} onclick={() => workflow.refresh()}>Refresh status</Button>
        {/if}
      </div>
    {/if}
  </Dialog.Content>
</Dialog.Root>
