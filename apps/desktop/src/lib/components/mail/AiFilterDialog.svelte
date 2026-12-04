<script lang="ts">
  import { onMount } from "svelte";
  import { request } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import { categoryCreationVersion } from "$lib/settings/categorization";
  import { createAiFilter, initialAiFilterState } from "./ai-filter";

  let { mailboxId, onclose, onapplied }: {
    mailboxId: string;
    onclose: () => void;
    onapplied: (mailboxId: string, previousVersion: number, confirmed: boolean) => void;
  } = $props();

  let data = $state(initialAiFilterState());
  let workflow: ReturnType<typeof createAiFilter>;
  const staleReview = $derived(!!data.review && data.reviewVersion !== categoryCreationVersion(data.progress));

  onMount(() => {
    workflow = createAiFilter(request, mailboxId, () => data, (next) => data = next, (id, version, confirmed) => {
      onapplied(id, version, confirmed);
      if (confirmed) onclose();
    });
    void workflow.refresh();
    return workflow.dispose;
  });

  function editPrompt() {
    data.review = undefined;
    data.reviewVersion = undefined;
  }
</script>

<Dialog.Root open={true} onOpenChange={(open) => { if (!open && data.busy !== "applying") onclose(); }}>
  <Dialog.Content class="sm:max-w-md" showCloseButton={data.busy !== "applying"}>
    <Dialog.Header>
      <Dialog.Title>Create AI view</Dialog.Title>
      <Dialog.Description>Describe how you want to organize your inbox.</Dialog.Description>
    </Dialog.Header>

    {#if data.review}
      <div class="space-y-2">
        <p class="text-sm font-medium">{data.review.name ?? "AI View"}</p>
        <ul aria-label="Categories" class="flex flex-wrap gap-1.5">
          {#each data.review.categories as category (category.id)}
            <li class="rounded-md bg-muted px-2 py-1 text-xs" title={category.description}>{category.name}</li>
          {/each}
        </ul>
      </div>
    {:else}
      <div class="space-y-2">
        <textarea aria-label="How to organize your inbox" bind:value={data.prompt} disabled={!!data.busy} rows="3" maxlength="2000" placeholder="Group by clients, invoices, and team updates" class="w-full rounded-md border bg-background p-2 text-sm"></textarea>
        <p class="text-xs text-muted-foreground">AI uses your prompt and sender, subject, and previews from up to 30 recent emails.</p>
      </div>
    {/if}

    {#if data.busy}
      <p role="status" class="text-sm text-muted-foreground">{data.busy === "loading" ? "Loading…" : data.busy === "generating" ? "Creating preview…" : "Saving view…"}</p>
    {/if}
    {#if data.error}<p role="alert" class="text-sm text-destructive">{data.error}</p>{/if}
    {#if staleReview && !data.requiresRefresh}<p role="alert" class="text-sm text-destructive">Views changed. Edit the prompt and preview it again.</p>{/if}

    <Dialog.Footer>
      {#if data.requiresRefresh}
        <Button variant="outline" disabled={!!data.busy} onclick={() => workflow.refresh()}>Refresh status</Button>
      {:else if data.review}
        <Button variant="outline" disabled={!!data.busy} onclick={editPrompt}>Edit prompt</Button>
        <Button disabled={!!data.busy || staleReview} onclick={() => workflow.apply()}>Save view</Button>
      {:else}
        <Button disabled={!!data.busy || !data.progress || !data.prompt.trim()} onclick={() => workflow.generate()}>Preview</Button>
      {/if}
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
