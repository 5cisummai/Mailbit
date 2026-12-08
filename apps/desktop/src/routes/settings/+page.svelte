<script lang="ts">
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { toast } from "svelte-sonner";
  import { signOut } from "$lib/api";
  import ShortcutReference from "$lib/components/ShortcutReference.svelte";
  import { Button } from "$lib/components/ui/button";
  import { Checkbox } from "$lib/components/ui/checkbox";
  import * as Item from "$lib/components/ui/item";
  import * as Select from "$lib/components/ui/select";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import { desktopSidebarContentClass, desktopSidebarLabelClass, desktopSidebarRowClass, desktopSidebarWidth } from "$lib/components/ui/sidebar/desktop-sidebar";
  import { aiSettings } from "$lib/settings/ai.svelte";
  import { settingsSections } from "$lib/settings/search";
  import { appearanceModes, mailListAvatarModes, uiSettings } from "$lib/settings/ui.svelte";
  import { ArrowLeft, BookOpen, CreditCard, Info, Keyboard, List, Monitor, Navigation, ShieldCheck, UserRound } from "@lucide/svelte";
  import AboutSettings from "./AboutSettings.svelte";
  import AccountsSettings from "./AccountsSettings.svelte";
  import AccountDataSettings from "./AccountDataSettings.svelte";
  import BillingSettings from "./BillingSettings.svelte";
  import PrimaryColorSetting from "./PrimaryColorSetting.svelte";
  import FontSetting from "./FontSetting.svelte";
  import MailLayoutSetting from "./MailLayoutSetting.svelte";
  import PrivacySettings from "./PrivacySettings.svelte";
  import ReadingSettings from "./ReadingSettings.svelte";
  import SmartCategorization from "./SmartCategorization.svelte";

  const sectionIcons = {
    appearance: Monitor,
    "mail-list": List,
    reading: BookOpen,
    privacy: ShieldCheck,
    "smart-features": Navigation,
    shortcuts: Keyboard,
    account: UserRound,
    billing: CreditCard,
    about: Info,
  };
  const sections = settingsSections.map((item) => ({ ...item, icon: sectionIcons[item.id] }));

  const section = $derived(
    sections.find(({ id }) => id === page.url.searchParams.get("section")) ?? sections[0],
  );
  const groupClass = "overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10";
  const itemClass = "rounded-none";
  const mailDisplayToggles = [
    { id: "mail-labels", title: "Show labels", description: "Show labels in the message list.", preference: uiSettings.mailListLabels },
    { id: "mail-snippets", title: "Show snippets", description: "Show a preview below each subject.", preference: uiSettings.mailListSnippets },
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
  <Sidebar.Root collapsible="none" class="h-auto w-full shrink-0 border-b border-border/70 bg-transparent windows-sidebar-surface p-2 sm:w-(--sidebar-width) sm:border-b-0">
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
          </Sidebar.GroupContent>
        </Sidebar.Group>
      </nav>
    </Sidebar.Content>
  </Sidebar.Root>

  <Sidebar.Inset class="min-w-0 px-5 pt-9 pb-12 text-foreground sm:rounded-xl sm:border sm:border-border/70 sm:px-8 sm:pt-14 lg:px-12 lg:pt-16">
    <section class="settings-content mx-auto w-full max-w-[640px]" aria-labelledby="settings-section-title">
      <h1 id="settings-section-title" class="mb-6 text-2xl font-medium tracking-normal">{section.title}</h1>

      {#if section.id === "smart-features"}
        <div class="flex flex-col gap-6">
          <Item.Group class={groupClass}>
            <Item.Root size="sm" role="listitem" class={itemClass}>
              <Item.Content>
                <Item.Title><label for="ai-agent">Agent</label></Item.Title>
                <Item.Description id="ai-agent-description" class="line-clamp-none">
                  Ask questions and run mail tasks with the Agent. Turn this off to hide Agent from the sidebar.
                </Item.Description>
              </Item.Content>
              <Item.Actions>
                <Checkbox
                  id="ai-agent"
                  aria-describedby="ai-agent-description"
                  checked={aiSettings.agent.checked}
                  onCheckedChange={(checked) => aiSettings.agent.set(checked === true)}
                />
              </Item.Actions>
            </Item.Root>
          </Item.Group>
          <SmartCategorization />
        </div>
      {:else if section.id === "shortcuts"}
        <ShortcutReference />
      {:else if section.id === "about"}
        <AboutSettings />
      {:else if section.id === "billing"}
        <BillingSettings />
      {:else if section.id === "account"}
        <div class="flex flex-col gap-6">
          <AccountsSettings />
          <section aria-labelledby="account-session-heading" class="flex flex-col gap-2">
          <h2 id="account-session-heading" class="text-sm font-medium text-muted-foreground">Session</h2>
          <Item.Group class={groupClass}>
            <Item.Root size="sm" role="listitem" class={itemClass}>
              <Item.Content>
                <Item.Title>Mailbit session</Item.Title>
              </Item.Content>
              <Item.Actions>
                <Button variant="outline" size="sm" onclick={handleSignOut}>Sign out</Button>
              </Item.Actions>
            </Item.Root>
          </Item.Group>
          </section>
          <AccountDataSettings />
        </div>
      {:else}
      <Item.Group class={groupClass}>
        {#if section.id === "appearance"}
          <Item.Root size="sm" role="listitem" class={itemClass}>
            <Item.Content>
              <Item.Title id="theme-label">Theme</Item.Title>
              <Item.Description id="theme-description">Choose a light or dark appearance.</Item.Description>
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
          <Item.Separator />
          <FontSetting />
        {:else if section.id === "mail-list"}
          <MailLayoutSetting kind="view" />
          <Item.Separator />
          <MailLayoutSetting kind="density" />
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
              <Item.Description id="mail-avatars-description">Show an avatar next to the sender.</Item.Description>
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

<style>
  .settings-content :global([data-slot="item-separator"]) {
    margin-inline: 1rem;
    width: calc(100% - 2rem);
  }
</style>
