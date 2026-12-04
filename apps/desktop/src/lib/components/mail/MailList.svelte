<script lang="ts">
  import * as Collapsible from "$lib/components/ui/collapsible";
  import * as Avatar from "$lib/components/ui/avatar";
  import { uiSettings } from "$lib/settings/ui.svelte";
  import { Button } from "$lib/components/ui/button";
  import { Badge } from "$lib/components/ui/badge";
  import { Checkbox } from "$lib/components/ui/checkbox";
  import { Skeleton } from "$lib/components/ui/skeleton";
  import { ChevronRight, Paperclip } from "@lucide/svelte";
  import { navigateRows } from "./mail-list-keyboard";
  import { senderColorClass } from "./sender-colors";
  import { categoryDefinitions, type CategoryDefinition } from "$lib/settings/categorization";
  import {
    formatReceived,
    hasAttachments,
    messageCategoryLabel,
    sampleLabels,
    senderInitials,
    type MessageEntry,
    type MessageGroup,
  } from "./types";

  const categoryBadgeClasses = [
    "bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
    "bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200",
    "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
    "bg-violet-50 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  ];

  let {
    grouping,
    visibleEntries,
    visibleGroups,
    showCategorySubgroups,
    categoryGroups,
    categories = categoryDefinitions,
    isGroupOpen,
    ongroupopenchange,
    visibleFields,
    focusedMessageId = null,
    senderPhotos = {},
    isChecked,
    emptyStatus,
    listLabel = "Messages",
    hasFilters = false,
    nextCursor = null,
    loading = false,
    paginationError = "",
    onclearfilters,
    onloadmore,
    onselect,
    oncheckedchange,
  }: {
    grouping: string;
    visibleEntries: MessageEntry[];
    visibleGroups: MessageGroup[];
    showCategorySubgroups: boolean;
    categoryGroups: (MessageGroup & { key: string; categories: (MessageGroup & { key: string })[] })[];
    categories?: CategoryDefinition[];
    isGroupOpen: (key: string) => boolean;
    ongroupopenchange: (key: string, open: boolean) => void;
    visibleFields: string[];
    focusedMessageId?: string | null;
    senderPhotos?: Record<string, string | null>;
    isChecked: (subject: string) => boolean;
    emptyStatus: string;
    listLabel?: string;
    hasFilters?: boolean;
    nextCursor?: string | null;
    loading?: boolean;
    paginationError?: string;
    onclearfilters: () => void;
    onloadmore: () => void;
    onselect: (index: number) => void;
    oncheckedchange: (subject: string, checked: boolean) => void;
  } = $props();

  const keyboardHelpId = $props.id();
  const showListSkeleton = $derived(visibleEntries.length === 0 && (loading || emptyStatus.startsWith("Loading")));

  function observeEnd(sentinel: HTMLElement) {
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (active && entries.at(-1)?.isIntersecting) onloadmore();
      },
      { root: sentinel.parentElement, rootMargin: "0px 0px 240px 0px" },
    );
    observer.observe(sentinel);
    return () => {
      active = false;
      observer.disconnect();
    };
  }
</script>

{#snippet categorySections(categories: (MessageGroup & { key: string })[])}
  {#each categories as category (category.key)}
    <Collapsible.Root open={isGroupOpen(category.key)} onOpenChange={(open) => ongroupopenchange(category.key, open)} class="px-2">
      <div class={["sticky z-10 -mx-2 bg-background px-2", grouping === "none" ? "top-0" : "top-10"]}>
        <Collapsible.Trigger class="group flex h-7 w-full items-center gap-1.5 rounded px-2 text-left text-sm font-medium hover:bg-muted/70 focus-visible:outline-2">
          <ChevronRight size={12} class="text-muted-foreground group-data-[state=open]:rotate-90" aria-hidden="true" />
          {category.name}
          <span class="text-xs font-normal text-muted-foreground tabular-nums" title="Loaded emails matching the current filters">{category.entries.length}<span class="sr-only"> loaded emails</span></span>
          <span class="h-px flex-1 bg-border/60" aria-hidden="true"></span>
        </Collapsible.Trigger>
      </div>
      <Collapsible.Content>
        {@render messageRows(category.entries, category.name)}
      </Collapsible.Content>
    </Collapsible.Root>
  {/each}
{/snippet}

{#snippet senderAvatar(message: MessageEntry["message"], size: "sm" | "default" = "sm")}
  {#if uiSettings.mailListAvatars === "always" || (uiSettings.mailListAvatars === "photos" && senderPhotos[message.id])}
    <Avatar.Root {size} class={["shrink-0", size === "sm" ? "size-5" : "size-8"]} aria-hidden="true">
      {#if senderPhotos[message.id]}
        <Avatar.Image src={senderPhotos[message.id]!} alt="" />
      {/if}
      {#if uiSettings.mailListAvatars === "always"}
        <Avatar.Fallback class={[size === "sm" ? "text-[9px]" : "text-xs", senderColorClass(message.sender, message.senderEmail)]}>
          {senderInitials(message.sender)}
        </Avatar.Fallback>
      {/if}
    </Avatar.Root>
  {/if}
{/snippet}

{#snippet senderField(
  message: MessageEntry["message"],
  size: "sm" | "default" = "sm",
  wrapperClass = "",
)}
  {#if visibleFields.includes("sender")}
    <span class={["inline-flex min-w-0 items-center gap-1.5", wrapperClass]}>
      {@render senderAvatar(message, size)}
      <span class="min-w-0 flex-1 truncate" title={message.sender}>{message.sender}</span>
    </span>
  {/if}
{/snippet}

{#snippet messageMeta(message: MessageEntry["message"], categoryLabel: ReturnType<typeof messageCategoryLabel>)}
  {#if visibleFields.includes("attachments") && hasAttachments(message)}
    <span title="Has attachments" class="inline-flex shrink-0 text-muted-foreground">
      <Paperclip size={13} aria-hidden="true" /><span class="sr-only">Has attachments</span>
    </span>
  {/if}
  {#if uiSettings.mailListLabels.checked && categoryLabel}
    <Badge class={["border-0", categoryBadgeClasses[Math.max(0, categories.findIndex((category) => category.id === message.category)) % categoryBadgeClasses.length]]}>{categoryLabel}</Badge>
  {/if}
  {#if uiSettings.mailListLabels.checked && message.label}
    <Badge variant="secondary" class={sampleLabels[message.label]}>{message.label}</Badge>
  {/if}
{/snippet}

{#snippet messageRows(items: MessageEntry[], label: string)}
  {@const comfortable = uiSettings.mailListDensity === "comfortable"}
  <ul aria-label={label} class="py-1">
    {#each items as { message, index } (message.id)}
      {@const categoryLabel = messageCategoryLabel(message.category, categories)}
      {@const preview = message.preview?.trim() ?? ""}
      <li id={`message-${index}`} class={[
        "group flex rounded-md px-3 text-sm hover:bg-muted/70",
        comfortable ? "items-start gap-2.5 py-2.5" : "items-center gap-2",
        uiSettings.mailListDensity === "compact" ? "min-h-8" : comfortable ? "min-h-14" : "min-h-10",
        { "bg-muted": isChecked(message.subject) || focusedMessageId === message.id },
      ]}>
        <Checkbox
          class={["pointer-fine:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=checked]:opacity-100", comfortable && "mt-2.5"]}
          aria-label={`Select ${message.subject}`}
          checked={isChecked(message.subject)}
          onCheckedChange={(checked) => oncheckedchange(message.subject, checked)}
        />
        {#if comfortable}
          <button id={`open-message-${index}`} type="button" data-message-row aria-describedby={keyboardHelpId} class="flex min-w-0 flex-1 items-start gap-3 rounded text-left focus-visible:outline-2" onkeydown={navigateRows} onclick={() => onselect(index)}>
            <span class={["mt-3 size-1.5 shrink-0 rounded-full", { "bg-primary": message.unread }]} aria-hidden="true"></span>
            {#if visibleFields.includes("sender")}
              {@render senderAvatar(message, "default")}
            {/if}
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex min-w-0 items-center gap-2">
                <span class={["min-w-0 flex-1 truncate", { "font-medium": message.unread }]}>{message.subject}</span>
                {@render messageMeta(message, categoryLabel)}
              </span>
              <span class="flex min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
                <span class="min-w-0 flex-1 truncate">
                  {#if uiSettings.mailListSnippets.checked && preview}
                    {preview}
                  {:else if visibleFields.includes("sender")}
                    <span class="block truncate" title={message.sender}>{message.sender}</span>
                  {:else}
                    &nbsp;
                  {/if}
                </span>
                {#if visibleFields.includes("time")}
                  <span class="shrink-0 tabular-nums">{formatReceived(message.receivedAt)}</span>
                {/if}
              </span>
            </span>
          </button>
        {:else}
          <button id={`open-message-${index}`} type="button" data-message-row aria-describedby={keyboardHelpId} class="flex min-w-0 flex-1 items-center gap-2 rounded text-left focus-visible:outline-2" onkeydown={navigateRows} onclick={() => onselect(index)}>
            <span class={["size-1.5 shrink-0 rounded-full", { "bg-primary": message.unread }]} aria-hidden="true"></span>
            {@render senderField(message, "sm", "hidden min-w-0 flex-[0_1_20%] max-w-60 text-muted-foreground sm:inline-flex")}
            <span class="min-w-0 flex-1">
              <span class={["block truncate", { "font-medium": message.unread }]}>{message.subject}</span>
              {#if uiSettings.mailListSnippets.checked && preview}
                <span class="block truncate text-xs text-muted-foreground">{preview}</span>
              {/if}
            </span>
            {@render messageMeta(message, categoryLabel)}
            {#if visibleFields.includes("time")}<span class="w-16 shrink-0 text-right text-xs text-muted-foreground">{formatReceived(message.receivedAt)}</span>{/if}
          </button>
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet listSkeleton(count: number, label: string)}
  {@const comfortable = uiSettings.mailListDensity === "comfortable"}
  <ul aria-busy="true" aria-label={label} class="space-y-1 py-1">
    {#each Array.from({ length: count }, (_, index) => index) as index (index)}
      <li class={[
        "flex rounded-md px-3",
        comfortable ? "items-start gap-2.5 py-2.5" : "items-center gap-2",
        uiSettings.mailListDensity === "compact" ? "min-h-8" : comfortable ? "min-h-14" : "min-h-10",
      ]}>
        <Skeleton class={["size-4 shrink-0 rounded-[4px]", comfortable && "mt-2.5"]} />
        <Skeleton class={["size-1.5 shrink-0 rounded-full", comfortable && "mt-3"]} />
        {#if comfortable}
          {#if visibleFields.includes("sender") && uiSettings.mailListAvatars !== "never"}
            <Skeleton class="size-8 shrink-0 rounded-full" />
          {/if}
          <div class="min-w-0 flex-1 space-y-1.5 pt-0.5">
            <Skeleton class="h-3.5" style="width: {52 + ((index * 17) % 36)}%" />
            <div class="flex items-center gap-2">
              <Skeleton class="h-3 flex-1" style="width: {40 + ((index * 13) % 30)}%" />
              <Skeleton class="h-3 w-8 shrink-0" />
            </div>
          </div>
        {:else}
          {#if visibleFields.includes("sender")}
            {#if uiSettings.mailListAvatars !== "never"}
              <Skeleton class="hidden size-5 shrink-0 rounded-full sm:block" />
            {/if}
            <Skeleton class="hidden h-3.5 w-20 shrink-0 sm:block" />
          {/if}
          <div class="min-w-0 flex-1 space-y-1.5">
            <Skeleton class="h-3.5" style="width: {52 + ((index * 17) % 36)}%" />
            {#if uiSettings.mailListSnippets.checked}
              <Skeleton class="h-3" style="width: {40 + ((index * 13) % 30)}%" />
            {/if}
          </div>
          {#if visibleFields.includes("time")}
            <Skeleton class="h-3 w-12 shrink-0" />
          {/if}
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<section aria-label={listLabel} data-mail-list class="no-scrollbar h-full min-w-0 flex-1 overflow-y-auto">
  <span id={keyboardHelpId} class="sr-only">Use up and down arrow keys to move between messages, or Home and End to jump to the first or last message. Press Enter to open.</span>
  {#if showListSkeleton}
    <div class="p-2">
      <span class="sr-only" role="status">Loading messages</span>
      {@render listSkeleton(10, "Loading messages")}
    </div>
  {:else if visibleEntries.length === 0}
    <div class="grid justify-items-center gap-2 p-8 text-sm text-muted-foreground">
      <p>{hasFilters ? "No messages match your filters." : emptyStatus}</p>
      {#if hasFilters}<Button variant="outline" size="sm" onclick={onclearfilters}>Clear filters</Button>{/if}
    </div>
  {:else if showCategorySubgroups}
    {#each categoryGroups as group (group.key)}
      {#if grouping === "none"}
        {@render categorySections(group.categories)}
      {:else}
        <Collapsible.Root open={isGroupOpen(group.key)} onOpenChange={(open) => ongroupopenchange(group.key, open)} class="px-2">
          <div class="sticky top-0 z-20 -mx-2 bg-background px-2 pt-2">
            <Collapsible.Trigger class="group flex h-9 w-full items-center gap-2 rounded-md bg-muted px-3 text-left text-sm font-medium focus-visible:outline-2">
              <ChevronRight size={14} class="text-muted-foreground group-data-[state=open]:rotate-90" aria-hidden="true" />
              {group.name}
              <span class="text-xs font-normal text-muted-foreground tabular-nums">{group.entries.length}<span class="sr-only"> loaded emails</span></span>
            </Collapsible.Trigger>
          </div>
          <Collapsible.Content>
            {@render categorySections(group.categories)}
          </Collapsible.Content>
        </Collapsible.Root>
      {/if}
    {/each}
  {:else if grouping === "none"}
    <div class="p-2">{@render messageRows(visibleEntries, "Messages")}</div>
  {:else}
    {#each visibleGroups as group (group.name)}
      <Collapsible.Root open={true} class="px-2">
        <div class="sticky top-0 z-20 -mx-2 bg-background px-2 pt-2">
          <Collapsible.Trigger class="group flex h-9 w-full items-center gap-2 rounded-md bg-muted px-3 text-left text-sm font-medium focus-visible:outline-2">
            <ChevronRight size={14} class="text-muted-foreground group-data-[state=open]:rotate-90" />
            {group.name}
            <span class="text-xs font-normal text-muted-foreground tabular-nums">{group.entries.length}</span>
          </Collapsible.Trigger>
        </div>
        <Collapsible.Content>
          {@render messageRows(group.entries, group.name)}
        </Collapsible.Content>
      </Collapsible.Root>
    {/each}
  {/if}
  {#if nextCursor && !showListSkeleton}
    {#if loading}
      <div class="p-2">
        <span class="sr-only" role="status">Loading more messages</span>
        {@render listSkeleton(3, "Loading more messages")}
      </div>
    {:else if paginationError}
      <div class="grid justify-items-center gap-2 p-4 text-center text-sm text-muted-foreground">
        <p role="status">{paginationError}</p>
        <Button variant="outline" size="sm" onclick={onloadmore}>Retry</Button>
      </div>
    {:else}
      <!-- Re-observe after each page even when filtering keeps the sentinel in view. -->
      {#key nextCursor}
        <div class="h-px" aria-hidden="true" {@attach observeEnd}></div>
      {/key}
    {/if}
  {/if}
</section>
