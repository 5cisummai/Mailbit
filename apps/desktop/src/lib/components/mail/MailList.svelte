<script lang="ts">
  import { timeZonePreference } from "$lib/settings/time-zone.svelte";
  import { tick, type Snippet } from "svelte";
  import { flip } from "svelte/animate";
  import { prefersReducedMotion } from "svelte/motion";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import * as Collapsible from "$lib/components/ui/collapsible";
  import * as Avatar from "$lib/components/ui/avatar";
  import { uiSettings } from "$lib/settings/ui.svelte";
  import { Button } from "$lib/components/ui/button";
  import { Badge } from "$lib/components/ui/badge";
  import CheckIcon from "@lucide/svelte/icons/check";
  import { Checkbox } from "$lib/components/ui/checkbox";
  import { Skeleton } from "$lib/components/ui/skeleton";
  import { ChevronRight, Ellipsis, ListFilter, MailPlus, MailWarning, Paperclip } from "@lucide/svelte";
  import type { MailFolder } from "./folders";
  import AttachmentChips from "./AttachmentChips.svelte";
  import MailEmptyState from "./MailEmptyState.svelte";
  import MessageCategoryBadge from "./MessageCategoryBadge.svelte";
  import { navigateRows } from "./mail-list-keyboard";
  import { senderColorClass } from "./sender-colors";
  import { categoryDefinitions, type CategoryDefinition } from "$lib/settings/categorization";
  import {
    formatReceived,
    hasAttachments,
    listCorrespondent,
    sampleLabels,
    senderInitials,
    type MessageEntry,
    type MessageGroup,
  } from "./types";

  let {
    visibleEntries,
    navigationEntries = visibleEntries,
    visibleGroups,
    showCategorySubgroups,
    categoryGroups,
    categories = categoryDefinitions,
    groupKey = (name: string) => name,
    isGroupOpen,
    ongroupopenchange,
    visibleFields,
    focusedMessageId = null,
    senderPhotos = {},
    selectable = true,
    isChecked,
    emptyStatus,
    mailboxState,
    mailboxId,
    emptyFolder,
    listLabel = "Messages",
    hasFilters = false,
    nextCursor = null,
    loadingMore = false,
    paginationPaused = false,
    paginationError = "",
    sparsePagination = false,
    onclearfilters,
    onretry,
    onloadmore,
    openOnNavigate = false,
    onselect,
    oncheckedchange,
    ongroupcheckedchange,
    rowMenu,
  }: {
    visibleEntries: MessageEntry[];
    navigationEntries?: MessageEntry[];
    visibleGroups: MessageGroup[];
    showCategorySubgroups: boolean;
    categoryGroups: (MessageGroup & { key: string; categories: (MessageGroup & { key: string })[] })[];
    categories?: CategoryDefinition[];
    groupKey?: (name: string) => string;
    isGroupOpen: (key: string) => boolean;
    ongroupopenchange: (key: string, open: boolean) => void;
    visibleFields: string[];
    focusedMessageId?: string | null;
    senderPhotos?: Record<string, string | null>;
    selectable?: boolean;
    isChecked: (id: string) => boolean;
    emptyStatus: string;
    mailboxId?: string;
    mailboxState: "loading" | "ready" | "error" | "connect" | "reconnect";
    emptyFolder: MailFolder;
    listLabel?: string;
    hasFilters?: boolean;
    nextCursor?: string | null;
    loadingMore?: boolean;
    paginationPaused?: boolean;
    paginationError?: string;
    sparsePagination?: boolean;
    onclearfilters: () => void;
    onretry: () => void;
    onloadmore: () => void;
    openOnNavigate?: boolean;
    onselect: (index: number) => void;
    oncheckedchange: (id: string, checked: boolean, extend?: boolean) => void;
    ongroupcheckedchange: (ids: string[], checked: boolean) => void;
    rowMenu?: Snippet<[MessageEntry]>;
  } = $props();

  const keyboardHelpId = $props.id();
  const showListSkeleton = $derived(visibleEntries.length === 0 && mailboxState === "loading");

  let lastFocusedId = $state<string>();
  let menuId = $state<string>();
  let menuOrigin: HTMLElement | null = null;
  let list: HTMLElement;
  // A native checkbox change event does not include modifier keys.
  let shiftSelectPending = false;
  $effect.pre(() => {
    const entries = navigationEntries;
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !list?.contains(active)) return;
    const row = active.closest<HTMLElement>("[data-message-id]");
    if (!row) return;
    const entry = entries.find(({ message }) => message.id === row.dataset.messageId);
    void tick().then(() => {
      if (document.activeElement !== document.body || !list.isConnected) return;
      const replacement = entry && document.getElementById(`open-message-${entry.index}`);
      (replacement ?? list.querySelector<HTMLElement>('[data-message-row][tabindex="0"]') ?? list).focus();
    });
  });
  const tabStopId = $derived(navigationEntries.find(({ message }) => message.id === lastFocusedId)?.message.id
    ?? navigationEntries.find(({ message }) => message.id === focusedMessageId)?.message.id
    ?? navigationEntries[0]?.message.id);

  function rowKeydown(event: KeyboardEvent, id: string) {
    if (event.defaultPrevented || event.isComposing) return;
    if (rowMenu && (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) {
      event.preventDefault();
      menuOrigin = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
      menuId = id;
      return;
    }
    navigateRows(event, openOnNavigate);
  }

  function openRow(event: MouseEvent & { currentTarget: HTMLButtonElement }, index: number) {
    // WebKit may leave focus on the previously focused control after a click.
    event.currentTarget.focus({ preventScroll: true });
    onselect(index);
  }

  function restoreMenuFocus(event: Event, id: string) {
    event.preventDefault();
    const origin = menuOrigin?.closest<HTMLElement>("[data-message-id]")?.dataset.messageId === id
      ? menuOrigin
      : null;
    if (origin) menuOrigin = null;
    const active = document.activeElement;
    if (active !== document.body && !active?.closest('[role="menu"]')) return;
    const row = Array.from(list.querySelectorAll<HTMLElement>("[data-message-id]"))
      .find((element) => element.dataset.messageId === id);
    const target = origin?.isConnected ? origin : row?.querySelector<HTMLElement>("[data-row-actions]");
    (target ?? list.querySelector<HTMLElement>('[data-message-row][tabindex="0"]') ?? list).focus();
  }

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

{#snippet groupHeader(group: MessageGroup, nested = false)}
  {@const checkedCount = group.entries.filter(({ message }) => isChecked(message.id)).length}
  <div class={["relative flex items-center rounded-md", !nested && "bg-muted"]}>
    {#if selectable}
      <Checkbox
        class={["absolute z-10", nested ? "left-2" : "left-3"]}
        aria-label={`Select all loaded messages in ${group.name}`}
        checked={checkedCount === group.entries.length}
        indeterminate={checkedCount > 0 && checkedCount < group.entries.length}
        onCheckedChange={(checked) => ongroupcheckedchange(group.entries.map(({ message }) => message.id), checked)}
      />
    {/if}
    <Collapsible.Trigger class={[
      "group flex w-full min-w-0 items-center rounded-md text-left text-sm font-medium focus-visible:outline-2",
      nested ? "h-7 gap-1.5 pr-2 pl-9 hover:bg-muted/70" : "h-9 gap-2 pr-3 pl-10",
      !selectable && "pl-3",
    ]}>
      <ChevronRight size={nested ? 12 : 14} class="shrink-0 text-muted-foreground group-data-[state=open]:rotate-90" aria-hidden="true" />
      <span class="truncate">{group.name}</span>
      <span class="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{group.entries.length}<span class="sr-only"> loaded emails</span></span>
      {#if nested}<span class="h-px flex-1 bg-border/60" aria-hidden="true"></span>{/if}
    </Collapsible.Trigger>
  </div>
{/snippet}

{#snippet categorySections(categories: (MessageGroup & { key: string })[])}
  {#each categories as category (category.key)}
    <Collapsible.Root open={isGroupOpen(category.key)} onOpenChange={(open) => ongroupopenchange(category.key, open)} class="px-2">
      <div class="sticky top-10 z-10 -mx-2 bg-background px-2">
        {@render groupHeader(category, true)}
      </div>
      <Collapsible.Content>
        {@render messageRows(category.entries, category.name)}
      </Collapsible.Content>
    </Collapsible.Root>
  {/each}
{/snippet}

{#snippet senderAvatar(message: MessageEntry["message"], size: "sm" | "default" = "sm")}
  {@const correspondent = listCorrespondent(message, emptyFolder.id)}
  {#if uiSettings.mailListAvatars === "always" || (uiSettings.mailListAvatars === "photos" && senderPhotos[message.id])}
    <Avatar.Root {size} class={["shrink-0", size === "sm" ? "size-5" : "size-8"]} aria-hidden="true">
      {#if senderPhotos[message.id]}
        <Avatar.Image src={senderPhotos[message.id]!} alt="" />
      {/if}
      {#if uiSettings.mailListAvatars === "always"}
        <Avatar.Fallback class={[size === "sm" ? "text-[9px]" : "text-xs", senderColorClass(correspondent.label, correspondent.email)]}>
          {senderInitials(correspondent.label)}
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
  {@const correspondent = listCorrespondent(message, emptyFolder.id)}
  {#if visibleFields.includes("sender")}
    <span class={["inline-flex min-w-0 items-center gap-1.5", wrapperClass]}>
      {@render senderAvatar(message, size)}
      <span class="min-w-0 flex-1 truncate" title={correspondent.label}>{correspondent.label}</span>
    </span>
  {/if}
{/snippet}

{#snippet messageMeta(message: MessageEntry["message"])}
  {#if visibleFields.includes("attachments") && hasAttachments(message)}
    <span title="Has attachments" class="inline-flex shrink-0 text-muted-foreground">
      <Paperclip size={13} aria-hidden="true" /><span class="sr-only">Has attachments</span>
    </span>
  {/if}
  {#if uiSettings.mailListLabels.checked}
    <MessageCategoryBadge category={message.category} {categories} />
  {/if}
  {#if uiSettings.mailListLabels.checked && message.label}
    <Badge variant="secondary" class={sampleLabels[message.label]}>{message.label}</Badge>
  {/if}
{/snippet}

{#snippet attachmentChips(message: MessageEntry["message"])}
  {#if visibleFields.includes("attachments") && hasAttachments(message)}
    {#key JSON.stringify([message.mailboxId, message.id])}
      <AttachmentChips mailboxId={message.mailboxId ?? mailboxId} messageId={message.id} draft={emptyFolder.id === "drafts"} names={message.attachments} />
    {/key}
  {/if}
{/snippet}

{#snippet messageRows(items: MessageEntry[], label: string)}
  {@const comfortable = uiSettings.mailListDensity === "comfortable"}
  {@const junkText = emptyFolder.id === "spam" ? "text-[#8e692f] dark:text-[#c8a265]" : ""}
  <ul aria-label={label} class="py-1">
    {#each items as { message, index } (message.id)}
      {@const preview = message.preview?.trim() ?? ""}
      {@const showSnippet = uiSettings.mailListSnippets.checked}
      {@const expandedAttachments = uiSettings.mailListDensity !== "compact" &&
        visibleFields.includes("attachments") && hasAttachments(message)}
      {@const tabIndex = tabStopId === message.id ? 0 : -1}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <li id={`message-${index}`} data-message-id={message.id} animate:flip={{ duration: prefersReducedMotion.current ? 0 : 160 }}
        oncontextmenu={(event) => {
          if (!rowMenu) return;
          event.preventDefault();
          menuOrigin = null;
          lastFocusedId = message.id;
          menuId = message.id;
        }}
        class={[
          "group flex rounded-md px-3 text-sm hover:bg-muted/70",
          comfortable ? "items-start gap-2.5 py-2.5" :
            expandedAttachments ? "items-start gap-2 py-2" : "items-center gap-2",
          uiSettings.mailListDensity === "compact" ? "min-h-8" :
            comfortable ? (expandedAttachments ? "min-h-[84px]" : "min-h-14") :
            expandedAttachments ? "min-h-20" : "min-h-10",
          { "bg-muted": (selectable && isChecked(message.id)) || focusedMessageId === message.id },
        ]}>
        {#if selectable}
          <span class={["relative size-4 shrink-0 pointer-fine:opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-checked:opacity-100", comfortable ? "mt-2.5" : expandedAttachments && "mt-0.5"]}>
            <input
              type="checkbox"
              tabindex={tabIndex}
              class="peer block size-4 appearance-none rounded-[4px] border border-input checked:border-primary checked:bg-primary focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring/50 dark:bg-input/30 dark:checked:bg-primary forced-colors:appearance-auto"
              aria-label={`Select ${message.subject}`}
              checked={isChecked(message.id)}
              onfocus={() => { lastFocusedId = message.id; }}
              onpointerdown={(event) => {
                shiftSelectPending = event.shiftKey;
              }}
              onchange={(event) => {
                const extend = shiftSelectPending;
                shiftSelectPending = false;
                oncheckedchange(message.id, event.currentTarget.checked, extend);
              }}
              onkeydown={(event) => {
                if (event.shiftKey && event.key === " ") {
                  event.preventDefault();
                  if (!event.repeat) oncheckedchange(message.id, !isChecked(message.id), true);
                } else {
                  rowKeydown(event, message.id);
                }
              }}
            />
            <CheckIcon aria-hidden="true" class="pointer-events-none absolute inset-px hidden size-3.5 text-primary-foreground peer-checked:block forced-colors:peer-checked:hidden" />
          </span>
        {/if}
        {#if comfortable}
          <button id={`open-message-${index}`} type="button" data-message-row tabindex={tabIndex} onfocus={() => { lastFocusedId = message.id; }} aria-current={focusedMessageId === message.id ? "true" : undefined} aria-describedby={keyboardHelpId} class="flex min-w-0 flex-1 items-start gap-3 rounded text-left focus-visible:outline-2" onkeydown={(event) => rowKeydown(event, message.id)} onclick={(event) => openRow(event, index)}>
            <span class={["mt-3 size-1.5 shrink-0 rounded-full", { "bg-primary": message.unread }]} aria-hidden="true"></span>
            {#if message.unread}<span class="sr-only">Unread</span>{/if}
            {#if visibleFields.includes("sender")}
              {@render senderAvatar(message, "default")}
            {/if}
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex min-w-0 items-center gap-2">
                {#if visibleFields.includes("sender")}
                  {@const correspondent = listCorrespondent(message, emptyFolder.id)}
                  <span
                    class={[
                      "min-w-0 truncate",
                      showSnippet ? "max-w-[40%] shrink-0" : "flex-1",
                      junkText,
                      { "font-medium": message.unread },
                    ]}
                    title={correspondent.label}
                  >{correspondent.label}</span>
                {/if}
                {#if showSnippet}
                  <span class={["min-w-0 flex-1 truncate", junkText, { "font-medium": message.unread }]}>{message.subject}</span>
                {/if}
                {@render messageMeta(message)}
              </span>
              <span class={["flex min-w-0 items-baseline gap-2", showSnippet && "text-xs text-muted-foreground"]}>
                <span class={["min-w-0 flex-1 truncate", junkText]}>
                  {#if showSnippet}
                    {#if preview}
                      {preview}
                    {:else}
                      &nbsp;
                    {/if}
                  {:else}
                    <span class={[{ "font-medium": message.unread }]}>{message.subject}</span>
                  {/if}
                </span>
                {#if visibleFields.includes("time")}
                  <span class="shrink-0 tabular-nums">{formatReceived(message.receivedAt, timeZonePreference.timeZone)}</span>
                {/if}
              </span>
              {#if expandedAttachments}
                <span class="mt-2 flex min-w-0 items-start gap-2">
                  {#if showSnippet && visibleFields.includes("sender")}
                    <span class={["invisible max-w-[40%] shrink-0 truncate", { "font-medium": message.unread }]} aria-hidden="true">{listCorrespondent(message, emptyFolder.id).label}</span>
                  {/if}
                  <span class="min-w-0 flex-1">{@render attachmentChips(message)}</span>
                </span>
              {/if}
            </span>
          </button>
        {:else}
          <button id={`open-message-${index}`} type="button" data-message-row tabindex={tabIndex} onfocus={() => { lastFocusedId = message.id; }} aria-current={focusedMessageId === message.id ? "true" : undefined} aria-describedby={keyboardHelpId} class="flex min-w-0 flex-1 flex-col rounded text-left focus-visible:outline-2" onkeydown={(event) => rowKeydown(event, message.id)} onclick={(event) => openRow(event, index)}>
            <span class="flex w-full min-w-0 items-center gap-2">
              <span class={["size-1.5 shrink-0 rounded-full", { "bg-primary": message.unread }]} aria-hidden="true"></span>
              {#if message.unread}<span class="sr-only">Unread</span>{/if}
              {@render senderField(message, "sm", `hidden min-w-0 flex-[0_1_20%] max-w-60 sm:inline-flex ${junkText || "text-muted-foreground"}`)}
              <span class={["min-w-0 flex-1 truncate", junkText, { "font-medium": message.unread }]}>
                {message.subject}
                {#if uiSettings.mailListSnippets.checked && preview}
                  <span class={junkText || "font-normal text-muted-foreground"}> - {preview}</span>
                {/if}
              </span>
              {@render messageMeta(message)}
              {#if visibleFields.includes("time")}<span class="w-16 shrink-0 text-right text-xs text-muted-foreground">{formatReceived(message.receivedAt, timeZonePreference.timeZone)}</span>{/if}
            </span>
            {#if expandedAttachments}
              <span class="mt-2 flex w-full min-w-0 items-start gap-2">
                <span class="w-1.5 shrink-0" aria-hidden="true"></span>
                {#if visibleFields.includes("sender")}
                  <span class="hidden flex-[0_1_20%] max-w-60 sm:inline-block" aria-hidden="true"></span>
                {/if}
                <span class="min-w-0 flex-1">{@render attachmentChips(message)}</span>
              </span>
            {/if}
          </button>
        {/if}
        {#if rowMenu}
          <DropdownMenu.Root bind:open={() => menuId === message.id, (open) => {
            if (open) {
              menuOrigin = null;
              menuId = message.id;
            }
            else if (menuId === message.id) menuId = undefined;
          }}>
            <DropdownMenu.Trigger
              data-row-actions
              tabindex={tabIndex}
              aria-label={`Actions for ${message.subject}`}
              class={["flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-muted focus-visible:outline-2 pointer-fine:opacity-0 group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100", !comfortable && expandedAttachments && "self-center"]}
              onfocus={() => { lastFocusedId = message.id; }}
            ><Ellipsis size={16} aria-hidden="true" /></DropdownMenu.Trigger>
            <DropdownMenu.Content class="w-52" onCloseAutoFocus={(event) => restoreMenuFocus(event, message.id)}>
              {@render rowMenu({ message, index })}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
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
            <div class="flex min-w-0 items-center gap-2">
              {#if visibleFields.includes("sender")}
                <Skeleton class="h-3.5 w-16 shrink-0" />
              {/if}
              {#if uiSettings.mailListSnippets.checked}
                <Skeleton class="h-3.5 flex-1" style="width: {52 + ((index * 17) % 36)}%" />
              {/if}
            </div>
            <div class="flex items-center gap-2">
              <Skeleton
                class={["flex-1", uiSettings.mailListSnippets.checked ? "h-3" : "h-3.5"]}
                style="width: {40 + ((index * 13) % 30)}%"
              />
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
          <Skeleton class="h-3.5 min-w-0 flex-1" style="width: {58 + ((index * 19) % 38)}%" />
          {#if visibleFields.includes("time")}
            <Skeleton class="h-3 w-12 shrink-0" />
          {/if}
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<section bind:this={list} tabindex="-1" aria-label={listLabel} data-mail-list class="no-scrollbar scroll-pt-20 h-full min-w-0 flex-1 overflow-y-auto">
  <span id={keyboardHelpId} class="sr-only">Use Up and Down to move between messages, or Home and End to jump to the first or last message. {openOnNavigate ? "The reader follows your selection." : "Press Enter or Space to open."} Tab to select the message{rowMenu ? " or open its actions" : ""}.</span>
  {#if showListSkeleton}
    <div class="p-2">
      <span class="sr-only" role="status">Loading messages</span>
      {@render listSkeleton(10, "Loading messages")}
    </div>
  {:else if visibleEntries.length === 0}
    {@const folderIsEmpty = emptyStatus === emptyFolder.emptyStatus}
    {@const connecting = mailboxState === "connect" || mailboxState === "reconnect"}
    {@const filtered = mailboxState === "ready" && hasFilters && (folderIsEmpty || emptyStatus === "")}
    {@const labelEmpty = mailboxState === "ready" && !folderIsEmpty && emptyStatus !== ""}
    <MailEmptyState
      icon={connecting ? MailPlus : mailboxState === "error" ? MailWarning : filtered || labelEmpty ? ListFilter : emptyFolder.icon}
      title={connecting ? (mailboxState === "connect" ? "Connect a mailbox" : "Reconnect your mailbox") : filtered ? "No matching messages" : emptyStatus}
      description={connecting ? "Connect a mailbox in Account settings to see your messages." : filtered ? "Try changing your filters to see more messages." : mailboxState === "ready" && folderIsEmpty ? emptyFolder.emptyDescription : undefined}
      class="min-h-full py-12"
      announce
    >
      {#if connecting}
        <a href="/settings?section=account" class="mt-4 inline-flex items-center gap-2 rounded-md bg-primary/15 px-3 py-2 text-sm font-medium text-primary hover:bg-primary/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Account settings <ChevronRight class="size-4" aria-hidden="true" /></a>
      {:else if mailboxState === "error"}
        <Button variant="outline" size="sm" class="mt-4" onclick={onretry}>Retry</Button>
      {:else if filtered}
        <Button variant="outline" size="sm" class="mt-4" onclick={onclearfilters}>Clear filters</Button>
      {/if}
    </MailEmptyState>
  {:else if showCategorySubgroups}
    {#each categoryGroups as group (group.key)}
      <Collapsible.Root open={isGroupOpen(group.key)} onOpenChange={(open) => ongroupopenchange(group.key, open)} class="px-2">
        <div class="sticky top-0 z-20 -mx-2 bg-background px-2">
          {@render groupHeader(group)}
        </div>
        <Collapsible.Content>
          {@render categorySections(group.categories)}
        </Collapsible.Content>
      </Collapsible.Root>
    {/each}
  {:else}
    {#each visibleGroups as group (group.name)}
      {@const key = groupKey(group.name)}
      <Collapsible.Root open={isGroupOpen(key)} onOpenChange={(open) => ongroupopenchange(key, open)} class="px-2">
        <div class="sticky top-0 z-20 -mx-2 bg-background px-2">
          {@render groupHeader(group)}
        </div>
        <Collapsible.Content>
          {@render messageRows(group.entries, group.name)}
        </Collapsible.Content>
      </Collapsible.Root>
    {/each}
  {/if}
  {#if nextCursor && !showListSkeleton}
    {#if loadingMore}
      <div class="p-2">
        <span class="sr-only" role="status">Loading more messages</span>
        {@render listSkeleton(3, "Loading more messages")}
      </div>
    {:else if paginationError}
      <div class="grid justify-items-center gap-2 p-4 text-center text-sm text-muted-foreground">
        <p role="status">{paginationError}</p>
        <Button variant="outline" size="sm" onclick={onloadmore}>Retry</Button>
      </div>
    {/if}
    {#if !paginationError}
      <div class="flex justify-center p-4">
        <Button size="sm" variant="ghost" aria-disabled={loadingMore || paginationPaused}
          onclick={() => { if (!loadingMore && !paginationPaused) onloadmore(); }}>Load more messages</Button>
      </div>
    {/if}
    {#if !loadingMore && !paginationError && !paginationPaused && !(sparsePagination && visibleEntries.length === 0)}
      <!-- Re-observe after each page or refresh, even if the cursor stays in view. -->
      {#key nextCursor}
        <div class="h-px" aria-hidden="true" {@attach observeEnd}></div>
      {/key}
    {/if}
  {/if}
</section>
