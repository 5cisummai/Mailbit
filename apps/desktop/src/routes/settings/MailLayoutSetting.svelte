<script lang="ts">
  import * as Item from "$lib/components/ui/item";
  import { mailListDensities, mailListViews, uiSettings } from "$lib/settings/ui.svelte";

  let { kind }: { kind: "view" | "density" } = $props();
  const choices = $derived(kind === "view" ? mailListViews : mailListDensities);
</script>

<Item.Root size="sm" role="listitem" class="rounded-none">
  <fieldset class="w-full min-w-0">
    <legend class="mb-3 text-sm font-medium">{kind === "view" ? "Reading pane" : "Density"}</legend>
    <div class="flex flex-wrap gap-3">
      {#each Object.entries(choices) as [value, label] (value)}
        <label class="flex w-32 cursor-pointer flex-col gap-2 text-sm">
          <input
            class="peer sr-only"
            type="radio"
            name={kind === "view" ? "mail-list-view" : "mail-list-density"}
            checked={kind === "view" ? uiSettings.mailListView === value : uiSettings.mailListDensity === value}
            onchange={() => kind === "view" ? uiSettings.setMailListView(value) : uiSettings.setMailListDensity(value)}
          />
          <span class="preview peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring" aria-hidden="true">
            {#if kind === "view"}
              <span class:split={value === "split"} class="preview-window">
                <span class="preview-list">
                  {#each [1, 2, 3] as row (row)}
                    <span class="preview-row"><span></span><span></span></span>
                  {/each}
                </span>
                {#if value === "split"}<span class="preview-reader"><span></span><span></span><span></span></span>{/if}
              </span>
            {:else}
              <span class="preview-window density" class:comfortable={value === "comfortable"} class:compact={value === "compact"}>
                {#each [1, 2, 3] as row (row)}
                  <span class="density-row">
                    <span class="dot"></span>
                    <span class="density-lines" class:comfortable-lines={value === "comfortable"}>
                      {#if value === "comfortable"}
                        <span class="comfortable-primary"><span class="name"></span><span class="subject"></span></span>
                        <span class="preview-line"></span>
                      {:else}
                        <span class="inline-line"></span>
                      {/if}
                    </span>
                    <span class="date"></span>
                  </span>
                {/each}
              </span>
            {/if}
          </span>
          <span>{label}</span>
        </label>
      {/each}
    </div>
  </fieldset>
</Item.Root>

<style>
  .preview { display: flex; height: 5.5rem; align-items: center; padding: .5rem; border: 1px solid var(--border); border-radius: .65rem; background: var(--muted); }
  .preview-window { display: flex; width: 100%; height: 100%; overflow: hidden; border: 1px solid var(--border); border-radius: .35rem; background: var(--card); }
  .preview-list { display: flex; width: 100%; flex-direction: column; padding: .25rem; }
  .split .preview-list { width: 43%; border-right: 1px solid var(--border); }
  .preview-row { display: flex; flex: 1; flex-direction: column; justify-content: center; gap: .2rem; border-bottom: 1px solid var(--border); }
  .preview-row:last-child { border: 0; }
  .preview-row span, .preview-reader span, .density-lines span, .date { display: block; height: 3px; border-radius: 2px; background: var(--muted-foreground); opacity: .35; }
  .preview-row span:first-child { width: 55%; }
  .preview-row span:last-child { width: 80%; }
  .preview-reader { display: flex; flex: 1; flex-direction: column; gap: .3rem; padding: .55rem .4rem; }
  .preview-reader span:first-child { width: 70%; background: var(--primary); opacity: .8; }
  .preview-reader span:nth-child(2) { width: 90%; }
  .preview-reader span:last-child { width: 65%; }
  .density { flex-direction: column; justify-content: center; padding: .25rem .4rem; }
  .density-row { display: flex; min-height: .95rem; align-items: center; gap: .3rem; border-bottom: 1px solid var(--border); }
  .density-row:last-child { border: 0; }
  .comfortable .density-row { min-height: 1.2rem; }
  .compact .density-row { min-height: .7rem; }
  .dot { width: .3rem; height: .3rem; flex: none; border-radius: 50%; background: var(--primary); }
  .density-lines { display: flex; flex: 1; flex-direction: column; gap: .2rem; }
  .inline-line { width: 88%; }
  .comfortable-lines { gap: .25rem; }
  .comfortable-primary { display: flex; gap: .25rem; }
  .comfortable-primary .name { width: 28%; }
  .comfortable-primary .subject { flex: 1; min-width: 0; }
  .preview-line { width: 55%; }
  .date { width: .8rem; }
</style>
