<script lang="ts">
  import { onMount, tick } from "svelte";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { Check, ChevronDown } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button";
  import * as Command from "$lib/components/ui/command";
  import * as Item from "$lib/components/ui/item";
  import * as Popover from "$lib/components/ui/popover";
  import { uiSettings } from "$lib/settings/ui.svelte";

  let fonts = $state<string[]>([]);
  let open = $state(false);
  let unavailable = $state(false);
  let triggerRef = $state<HTMLButtonElement>(null!);

  onMount(async () => {
    if (!isTauri()) { unavailable = true; return; }
    try { fonts = await invoke<string[]>("system_fonts"); }
    catch { unavailable = true; }
  });

  function selectFont(font: string) {
    uiSettings.setFontFamily(font);
    open = false;
    tick().then(() => triggerRef?.focus());
  }
</script>

<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title id="font-label">Font</Item.Title>
    <Item.Description id="font-description">Choose a font for the app on this device.</Item.Description>
  </Item.Content>
  <Item.Actions>
    <Popover.Root bind:open>
      <Popover.Trigger bind:ref={triggerRef}>
        {#snippet child({ props })}
          <Button {...props} variant="outline" size="sm" class="w-44 justify-between" role="combobox" aria-expanded={open} aria-labelledby="font-label" aria-describedby="font-description">
            <span class="truncate">{uiSettings.fontFamily || "System default"}</span>
            <ChevronDown aria-hidden="true" />
          </Button>
        {/snippet}
      </Popover.Trigger>
      <Popover.Content class="w-64 p-0" align="end">
        <Command.Root>
          <Command.Input placeholder="Search fonts..." aria-label="Search fonts" />
          <Command.List>
            <Command.Empty>{unavailable ? "System fonts are unavailable." : "No fonts found."}</Command.Empty>
            <Command.Group>
              <Command.Item value="System default" onSelect={() => selectFont("")}>
                System default
                {#if !uiSettings.fontFamily}<Check class="ml-auto" />{/if}
              </Command.Item>
              {#each fonts as font (font)}
                <Command.Item value={font} onSelect={() => selectFont(font)}>
                  <span class="truncate">{font}</span>
                  {#if uiSettings.fontFamily === font}<Check class="ml-auto" />{/if}
                </Command.Item>
              {/each}
            </Command.Group>
          </Command.List>
        </Command.Root>
      </Popover.Content>
    </Popover.Root>
  </Item.Actions>
</Item.Root>
