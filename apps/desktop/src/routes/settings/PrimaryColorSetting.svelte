<script lang="ts">
  import * as Item from "$lib/components/ui/item";
  import { primaryColorIds, primaryColors, uiSettings } from "$lib/settings/ui.svelte";
</script>

<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title>Primary color</Item.Title>
    <Item.Description>
      Accent used for buttons, focus rings, and highlights. Current: {primaryColors[uiSettings.primaryColor].label}.
    </Item.Description>
  </Item.Content>
  <Item.Actions>
    <fieldset class="flex flex-wrap gap-2">
      <legend class="sr-only">Primary color</legend>
      {#each primaryColorIds as id (id)}
        <label class="cursor-pointer">
          <input
            class="peer sr-only"
            type="radio"
            name="primary-color"
            value={id}
            checked={uiSettings.primaryColor === id}
            onchange={() => uiSettings.setPrimaryColor(id)}
          />
          <span
            class="swatch block size-6 rounded-full border border-foreground/10 peer-checked:ring-2 peer-checked:ring-foreground peer-checked:ring-offset-2 peer-checked:ring-offset-background peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring"
            style:--swatch-light={primaryColors[id].light}
            style:--swatch-dark={primaryColors[id].dark}
            aria-hidden="true"
          ></span>
          <span class="sr-only">{primaryColors[id].label}</span>
        </label>
      {/each}
    </fieldset>
  </Item.Actions>
</Item.Root>

<style>
  .swatch {
    background-color: var(--swatch-light);
  }

  :global(.dark) .swatch {
    background-color: var(--swatch-dark);
  }
</style>
