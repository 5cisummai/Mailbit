<script lang="ts">
  import { Input } from "$lib/components/ui/input";
  import { Kbd } from "$lib/components/ui/kbd";
  import { filterShortcuts } from "$lib/shortcuts";

  let query = $state("");
  let shortcuts = $derived(filterShortcuts(query));
  let groups = $derived([...new Set(shortcuts.map((shortcut) => shortcut.context))]);

  const keyLabels: Record<string, string> = {
    Command: "⌘", Control: "Ctrl", "Up arrow": "↑", "Down arrow": "↓",
    "Left arrow": "←", "Right arrow": "→", Enter: "↵", Space: "Space",
  };
</script>

<div class="flex flex-col gap-6">
  <Input type="search" placeholder="Search shortcuts…" aria-label="Search shortcuts" bind:value={query} />

  {#if shortcuts.length > 0}
    {#each groups as group (group)}
      <section class="flex flex-col gap-2" aria-label={group}>
        <h2 class="text-sm font-medium text-muted-foreground">{group}</h2>
        <ul class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-x-6 gap-y-1">
          {#each shortcuts.filter((shortcut) => shortcut.context === group) as shortcut (shortcut.id)}
            <li class="flex min-h-10 min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1" title={shortcut.description}>
              <span class="min-w-0 text-sm">{shortcut.title}</span>
              <span class="flex flex-wrap items-center gap-1" aria-label={shortcut.keys}>
                {#each shortcut.keys.split(" / ") as alternative, index (index)}
                  {#if index > 0}<span class="text-xs text-muted-foreground" aria-hidden="true">or</span>{/if}
                  <span class="inline-flex gap-1" aria-hidden="true">
                    {#each alternative.split(" + ") as key, keyIndex (keyIndex)}
                      <Kbd>{keyLabels[key] ?? key}</Kbd>
                    {/each}
                  </span>
                {/each}
              </span>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  {:else}
    <p role="status" class="text-sm text-muted-foreground">No shortcuts found.</p>
  {/if}
</div>
