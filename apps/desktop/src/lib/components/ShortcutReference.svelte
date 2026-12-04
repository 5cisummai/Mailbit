<script lang="ts">
  import { Input } from "$lib/components/ui/input";
  import { filterShortcuts } from "$lib/shortcuts";

  let query = $state("");
  let shortcuts = $derived(filterShortcuts(query));
</script>

<div class="space-y-5">
  <p class="text-sm text-muted-foreground">
    Single-letter command shortcuts and shortcut customization are not supported.
  </p>

  <div class="space-y-2">
    <label for="shortcut-search" class="text-sm font-medium">Search shortcuts</label>
    <Input
      id="shortcut-search"
      type="search"
      placeholder="Search by action, key, or context"
      bind:value={query}
    />
  </div>

  {#if shortcuts.length > 0}
    <ul class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
      {#each shortcuts as shortcut (shortcut.id)}
        <li class="flex flex-col gap-2 border-b border-border/70 p-4 last:border-b-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div class="min-w-0 space-y-1">
            <h2 class="text-sm font-medium">{shortcut.title}</h2>
            <p class="text-sm text-muted-foreground">{shortcut.description}</p>
            <p class="text-xs text-muted-foreground">{shortcut.context}</p>
          </div>
          <kbd class="w-fit shrink-0 rounded-md border border-border bg-muted px-2 py-1 font-mono text-xs">{shortcut.keys}</kbd>
        </li>
      {/each}
    </ul>
  {:else}
    <p role="status" class="rounded-xl bg-card p-4 text-sm text-muted-foreground ring-1 ring-foreground/10">
      {#if query.trim()}
        No shortcuts match your search. Try a different action, key, or context.
      {:else}
        No shortcuts are available.
      {/if}
    </p>
  {/if}
</div>
