<script lang="ts">
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { toast } from "svelte-sonner";
  import { signOut } from "$lib/api";
  import ShortcutReference from "$lib/components/ShortcutReference.svelte";
  import { Button } from "$lib/components/ui/button";
  import { Checkbox } from "$lib/components/ui/checkbox";
  import { Input } from "$lib/components/ui/input";
  import * as Item from "$lib/components/ui/item";
  import * as Select from "$lib/components/ui/select";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import { desktopSidebarContentClass, desktopSidebarLabelClass, desktopSidebarRowClass, desktopSidebarWidth } from "$lib/components/ui/sidebar/desktop-sidebar";
  import { searchSettings, settingsSections } from "$lib/settings/search";
  import { appearanceModes, mailListAvatarModes, mailListDensities, mailListViews, uiSettings } from "$lib/settings/ui.svelte";
  import { ArrowLeft, BookOpen, Info, Keyboard, List, Monitor, ShieldCheck, Sparkles, UserRound } from "@lucide/svelte";
  import AboutSettings from "./AboutSettings.svelte";
  import AccountsSettings from "./AccountsSettings.svelte";
  import PrimaryColorSetting from "./PrimaryColorSetting.svelte";
  import PrivacySettings from "./PrivacySettings.svelte";
  import ReadingSettings from "./ReadingSettings.svelte";
  import SmartCategorization from "./SmartCategorization.svelte";

  const sectionIcons = {
    appearance: Monitor,
    "mail-list": List,
    reading: BookOpen,
    privacy: ShieldCheck,
    "smart-features": Sparkles,
    shortcuts: Keyboard,
    account: UserRound,
    about: Info,
  };
  const sections = settingsSections.map((item) => ({ ...item, icon: sectionIcons[item.id] }));

  const section = $derived(
    sections.find(({ id }) => id === page.url.searchParams.get("section")) ?? sections[0],
  );
  let searchQuery = $state("");
  const searchResults = $derived(searchSettings(searchQuery));
  const searching = $derived(searchQuery.trim().length > 0);
  const groupClass = "overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10";
  const itemClass = "rounded-none";
  const mailDisplayToggles = [
    { id: "mail-labels", title: "Show labels", description: "Show label badges in the message list without changing classification.", preference: uiSettings.mailListLabels },
    { id: "mail-snippets", title: "Show snippets", description: "Show a short preview below each subject.", preference: uiSettings.mailListSnippets },
  ];

  async function handleSignOut() {
    try {
      await signOut();
    } catch {
      toast.error("Could not remove your session from your credential store. Try signing out again.");
      return;
    }
    await goto(resolve("/"));
  }
</script>

<svelte:head><title>{section.title} · Settings · Mailbit</title></svelte:head>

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
      <nav aria-label="Settings">
        <Sidebar.Group class="p-0 pt-3 sm:pt-7">
          <Sidebar.GroupLabel class={desktopSidebarLabelClass}>Settings</Sidebar.GroupLabel>
          <Sidebar.GroupContent>
            <div class="px-2 pb-2">
              <label for="settings-search" class="sr-only">Search settings</label>
              <Input id="settings-search" type="search" placeholder="Search settings" bind:value={searchQuery} />
            </div>
            {#if searching}
              <p role="status" class="px-2 py-2 text-xs text-muted-foreground">
                {searchResults.length === 0
                  ? "No settings found. Try a different search."
                  : `${searchResults.length} ${searchResults.length === 1 ? "result" : "results"}`}
              </p>
              <Sidebar.Menu aria-label="Settings search results" class="gap-0">
                {#each searchResults as result (result.id)}
                  {@const resultSection = sections.find(({ id }) => id === result.section)}
                  <Sidebar.MenuItem>
                    <Sidebar.MenuButton class={`${desktopSidebarRowClass} h-auto min-h-9 py-1`}>
                      {#snippet child({ props })}
                        <a
                          href={`${resolve("/settings")}${result.section === "appearance" ? "" : `?section=${result.section}`}`}
                          onclick={() => searchQuery = ""}
                          {...props}
                        >
                          <span class="flex min-w-0 flex-col items-start">
                            <span class="truncate">{result.title}</span>
                            <span class="text-xs text-muted-foreground">{resultSection?.title}</span>
                          </span>
                        </a>
                      {/snippet}
                    </Sidebar.MenuButton>
                  </Sidebar.MenuItem>
                {/each}
              </Sidebar.Menu>
            {:else}
            <Sidebar.Menu class="flex-row flex-wrap gap-0 sm:flex-col">
              {#each sections as item (item.id)}
                <Sidebar.MenuItem>
                  <Sidebar.MenuButton class={desktopSidebarRowClass} isActive={section.id === item.id}>
                    {#snippet child({ props })}
                      <a
                        href={`${resolve("/settings")}${item.id === "appearance" ? "" : `?section=${item.id}`}`}
                        aria-current={section.id === item.id ? "page" : undefined}
                        {...props}
                      ><item.icon aria-hidden="true" /><span>{item.title}</span></a>
                    {/snippet}
                  </Sidebar.MenuButton>
                </Sidebar.MenuItem>
              {/each}
            </Sidebar.Menu>
            {/if}
          </Sidebar.GroupContent>
        </Sidebar.Group>
      </nav>
    </Sidebar.Content>
  </Sidebar.Root>

  <Sidebar.Inset class="min-w-0 px-5 pt-9 pb-12 text-foreground sm:rounded-xl sm:border sm:border-border/70 sm:px-8 sm:pt-14 lg:px-12 lg:pt-16">
    <section class="mx-auto w-full max-w-[640px]" aria-labelledby="settings-section-title">
      <h1 id="settings-section-title" class="mb-6 text-2xl font-semibold tracking-tight">{section.title}</h1>

      {#if section.id === "smart-features"}
        <SmartCategorization />
      {:else if section.id === "shortcuts"}
        <ShortcutReference />
      {:else if section.id === "about"}
        <AboutSettings />
      {:else if section.id === "account"}
        <div class="space-y-4">
          <AccountsSettings />
          <Item.Group class={groupClass}>
            <Item.Root size="sm" role="listitem" class={itemClass}>
              <Item.Content>
                <Item.Title>Session</Item.Title>
                <Item.Description>Sign out of Mailbit on this device.</Item.Description>
              </Item.Content>
              <Item.Actions>
                <Button variant="outline" size="sm" onclick={handleSignOut}>Sign out</Button>
              </Item.Actions>
            </Item.Root>
          </Item.Group>
        </div>
      {:else}
      <Item.Group class={groupClass}>
        {#if section.id === "appearance"}
          <Item.Root size="sm" role="listitem" class={itemClass}>
            <Item.Content>
              <Item.Title id="theme-label">Theme</Item.Title>
              <Item.Description id="theme-description">Choose how Mailbit looks on this device.</Item.Description>
            </Item.Content>
            <Item.Actions>
              <Select.Root type="single" value={uiSettings.appearance} onValueChange={uiSettings.setAppearance}>
                <Select.Trigger size="sm" class="min-w-32 justify-between" aria-labelledby="theme-label" aria-describedby="theme-description">
                  {appearanceModes[uiSettings.appearance]}
                </Select.Trigger>
                <Select.Content>
                  {#each Object.entries(appearanceModes) as [value, label] (value)}
                    <Select.Item {value} {label}>{label}</Select.Item>
                  {/each}
                </Select.Content>
              </Select.Root>
            </Item.Actions>
          </Item.Root>
          <Item.Separator />
          <PrimaryColorSetting />
        {:else if section.id === "mail-list"}
          <Item.Root size="sm" role="listitem" class={itemClass}>
            <Item.Content>
              <Item.Title id="mail-view-label">View</Item.Title>
              <Item.Description id="mail-view-description">Choose a split view or a full-width message list.</Item.Description>
            </Item.Content>
            <Item.Actions>
              <Select.Root type="single" value={uiSettings.mailListView} onValueChange={uiSettings.setMailListView}>
                <Select.Trigger size="sm" class="min-w-32 justify-between" aria-labelledby="mail-view-label" aria-describedby="mail-view-description">
                  {mailListViews[uiSettings.mailListView]}
                </Select.Trigger>
                <Select.Content>
                  {#each Object.entries(mailListViews) as [value, label] (value)}
                    <Select.Item {value} {label}>{label}</Select.Item>
                  {/each}
                </Select.Content>
              </Select.Root>
            </Item.Actions>
          </Item.Root>
          <Item.Separator />
          <Item.Root size="sm" role="listitem" class={itemClass}>
            <Item.Content>
              <Item.Title id="mail-density-label">Density</Item.Title>
              <Item.Description id="mail-density-description">Comfortable is two lines; balanced and compact stay on one row.</Item.Description>
            </Item.Content>
            <Item.Actions>
              <Select.Root type="single" value={uiSettings.mailListDensity} onValueChange={uiSettings.setMailListDensity}>
                <Select.Trigger size="sm" class="min-w-32 justify-between" aria-labelledby="mail-density-label" aria-describedby="mail-density-description">
                  {mailListDensities[uiSettings.mailListDensity]}
                </Select.Trigger>
                <Select.Content>
                  {#each Object.entries(mailListDensities) as [value, label] (value)}
                    <Select.Item {value} {label}>{label}</Select.Item>
                  {/each}
                </Select.Content>
              </Select.Root>
            </Item.Actions>
          </Item.Root>
          {#each mailDisplayToggles as { id, title, description, preference } (id)}
            <Item.Separator />
            <Item.Root size="sm" role="listitem" class={itemClass}>
              <Item.Content>
                <Item.Title><label for={id}>{title}</label></Item.Title>
                <Item.Description id={`${id}-description`}>{description}</Item.Description>
              </Item.Content>
              <Item.Actions>
                <Checkbox {id} aria-describedby={`${id}-description`} checked={preference.checked} onCheckedChange={(checked) => preference.set(checked === true)} />
              </Item.Actions>
            </Item.Root>
          {/each}
          <Item.Separator />
          <Item.Root size="sm" role="listitem" class={itemClass}>
            <Item.Content>
              <Item.Title id="mail-avatars-label">Show sender avatars</Item.Title>
              <Item.Description id="mail-avatars-description">When Sender is shown in the message list, include a mini avatar beside the name.</Item.Description>
            </Item.Content>
            <Item.Actions>
              <Select.Root type="single" value={uiSettings.mailListAvatars} onValueChange={uiSettings.setMailListAvatars}>
                <Select.Trigger size="sm" class="min-w-44 justify-between" aria-labelledby="mail-avatars-label" aria-describedby="mail-avatars-description">
                  {mailListAvatarModes[uiSettings.mailListAvatars]}
                </Select.Trigger>
                <Select.Content>
                  {#each Object.entries(mailListAvatarModes) as [value, label] (value)}
                    <Select.Item {value} {label}>{label}</Select.Item>
                  {/each}
                </Select.Content>
              </Select.Root>
            </Item.Actions>
          </Item.Root>
        {:else if section.id === "reading"}
          <ReadingSettings />
        {:else if section.id === "privacy"}
          <PrivacySettings />
        {/if}
      </Item.Group>
      {/if}
    </section>
  </Sidebar.Inset>
</Sidebar.Provider>
