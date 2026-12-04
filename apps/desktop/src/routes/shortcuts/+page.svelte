<script lang="ts">
  import { resolve } from "$app/paths";
  import ShortcutReference from "$lib/components/ShortcutReference.svelte";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import {
    desktopSidebarContentClass,
    desktopSidebarRowClass,
    desktopSidebarWidth,
  } from "$lib/components/ui/sidebar/desktop-sidebar";
  import { ArrowLeft } from "@lucide/svelte";
</script>

<svelte:head><title>Keyboard shortcuts · Mailbit</title></svelte:head>

<Sidebar.Provider style="--sidebar-width: {desktopSidebarWidth}px;" class="flex-col sm:flex-row">
  <Sidebar.Root collapsible="none" class="h-auto w-full shrink-0 border-b border-border/70 bg-transparent p-2 sm:w-(--sidebar-width) sm:border-b-0">
    <div class="h-8 shrink-0 select-none" data-tauri-drag-region aria-hidden="true"></div>
    <Sidebar.Content class={desktopSidebarContentClass}>
      <Sidebar.Group class="p-0">
        <Sidebar.Menu aria-label="Actions" class="gap-0">
          <Sidebar.MenuItem>
            <Sidebar.MenuButton class={desktopSidebarRowClass}>
              {#snippet child({ props })}
                <a href={resolve("/inbox")} {...props}><ArrowLeft aria-hidden="true" /><span>Back to inbox</span></a>
              {/snippet}
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>
        </Sidebar.Menu>
      </Sidebar.Group>
    </Sidebar.Content>
  </Sidebar.Root>

  <Sidebar.Inset class="min-w-0 px-5 pt-9 pb-12 text-foreground sm:rounded-xl sm:border sm:border-border/70 sm:px-8 sm:pt-14 lg:px-12 lg:pt-16">
    <section class="mx-auto w-full max-w-[640px]" aria-labelledby="shortcuts-title">
      <h1 id="shortcuts-title" class="mb-6 text-2xl font-semibold tracking-tight">Keyboard shortcuts</h1>
      <ShortcutReference />
    </section>
  </Sidebar.Inset>
</Sidebar.Provider>
