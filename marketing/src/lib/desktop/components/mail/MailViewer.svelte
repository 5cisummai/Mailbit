<script lang="ts">
  import { LinkPreview as HoverCard } from "bits-ui";
  import * as Collapsible from "#lib/desktop/components/ui/collapsible";
  import * as DropdownMenu from "#lib/desktop/components/ui/dropdown-menu";
  import { Button, buttonVariants } from "#lib/desktop/components/ui/button";
  import * as Avatar from "#lib/desktop/components/ui/avatar";
  import { Badge } from "#lib/desktop/components/ui/badge";
  import { Skeleton } from "#lib/desktop/components/ui/skeleton";
  import { Archive, Trash2, Clock, Star, Tag, Tags, ChevronUp, ChevronDown, Paperclip, Reply, Forward, MailOpen, Mail, FileText, Info } from "@lucide/svelte";
  import * as Tooltip from "#lib/desktop/components/ui/tooltip";
  import { privacySettings } from "#lib/desktop/settings/privacy.svelte";
  import { readingSettings, readingTextScale } from "#lib/desktop/settings/reading.svelte";
  import PlainMessageBody from "./PlainMessageBody.svelte";
  import EmailBody from "./EmailBody.svelte";
  import ReaderConversation from "./ReaderConversation.svelte";
  import MailEmptyState from "./MailEmptyState.svelte";
  import MessageCategoryBadge from "./MessageCategoryBadge.svelte";
  import { type MessageCategory } from "./category-corrections";
  import { categoryDefinitions, uncategorizedCategory, type CategoryDefinition } from "#lib/desktop/settings/categorization";
  import { htmlToText } from "./html-to-text";
  import { senderColorClass } from "./sender-colors";
  import { formatReceived, messageCategoryLabel, sampleLabels, senderInitials, type MailLabel, type Message } from "./types";
  import type { MailFolderId } from "./folders";

  let {
    message = undefined,
    messageId = null,
    mailboxId = "",
    folderLabel = "Inbox",
    folder = undefined,
    senderPhoto = null,
    readerStatus = "",
    readStatus = "",
    bodyLoading = false,
    showEmpty = false,
    readerOnly = false,
    canGoPrevious = false,
    canGoNext = false,
    canModify = false,
    canSend = false,
    actionPending = false,
    categoryPending = false,
    categoryError = "",
    categories = categoryDefinitions,
    labels = [],
    singleLabel = false,
    onprevious,
    onnext,
    onarchive,
    ontrash,
    onstar,
    onmarkread,
    onsnooze,
    ontogglelabel,
    oncategorychange,
    onreply,
    onforward,
  }: {
    message?: Message;
    messageId?: string | null;
    mailboxId?: string;
    folderLabel?: string;
    folder?: MailFolderId;
    senderPhoto?: string | null;
    readerStatus?: string;
    readStatus?: string;
    bodyLoading?: boolean;
    showEmpty?: boolean;
    readerOnly?: boolean;
    canGoPrevious?: boolean;
    canGoNext?: boolean;
    canModify?: boolean;
    canSend?: boolean;
    actionPending?: boolean;
    categoryPending?: boolean;
    categoryError?: string;
    categories?: CategoryDefinition[];
    labels?: MailLabel[];
    singleLabel?: boolean;
    onprevious?: () => void;
    onnext?: () => void;
    onarchive?: () => void;
    ontrash?: () => void;
    onstar?: () => void;
    onmarkread?: () => void;
    onsnooze?: (until: string) => void;
    ontogglelabel?: (labelId: string, enabled: boolean) => void;
    oncategorychange?: (category: MessageCategory) => void;
    onreply?: () => void;
    onforward?: () => void;
  } = $props();

  let readerHeading: HTMLHeadingElement | undefined = $state();
  let categoryMenuOpen = $state(false);
  const busy = $derived(actionPending || bodyLoading || !message);
  const modifyTitle = $derived(canModify ? undefined : "Reconnect this mailbox in Account settings to grant write access");
  const sendTitle = $derived(canSend ? undefined : "Reconnect this mailbox in Account settings to grant send access");
  const starred = $derived(Boolean(message?.starred));
  const activeLabelIds = $derived(new Set(message?.labelIds ?? []));
  const hasCategory = $derived(Boolean(messageCategoryLabel(message?.category, categories)));
  const appliedLabels = $derived(labels.filter((label) => activeLabelIds.has(label.id)));
  const visibleLabelCount = $derived(3 - Number(hasCategory) - Number(Boolean(message?.label)));
  const overflowLabels = $derived(appliedLabels.slice(visibleLabelCount));
  const textScale = $derived(readingTextScale[readingSettings.textSize]);
  const isDrafts = $derived(folder === "drafts");
  const plainBody = $derived.by(() => {
    if (!readingSettings.plainText || !message) return "";
    if (message.body != null) return message.body;
    return message.html && typeof document !== "undefined" ? htmlToText(message.html) : message.preview;
  });

  const snoozeOptions = [
    { label: "Later today", hours: 3 },
    { label: "Tomorrow morning", hours: 24 },
    { label: "Tomorrow afternoon", hours: 30 },
    { label: "Next week", hours: 24 * 7 },
  ];

  function snoozeUntil(hours: number) {
    return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  }

  function messageToolbar(node: HTMLDivElement) {
    let current: HTMLButtonElement | undefined;

    function buttons() {
      return Array.from(node.querySelectorAll<HTMLButtonElement>("button[data-message-action]"));
    }

    function syncTabStops() {
      const all = buttons();
      const enabled = all.filter((button) => !button.disabled);
      if (!current || !enabled.includes(current)) current = enabled[0];
      for (const button of all) button.tabIndex = button === current ? 0 : -1;
    }

    function handleFocus(event: FocusEvent) {
      if (!(event.target instanceof HTMLButtonElement) || !buttons().includes(event.target)) return;
      current = event.target;
      syncTabStops();
    }

    function handleKeydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const enabled = buttons().filter((button) => !button.disabled);
      const index = enabled.findIndex((button) => button === event.target);
      if (index < 0) return;

      const rtl = getComputedStyle(node).direction === "rtl";
      let nextIndex: number;
      if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = enabled.length - 1;
      else if (event.key === "ArrowRight") nextIndex = (index + (rtl ? -1 : 1) + enabled.length) % enabled.length;
      else if (event.key === "ArrowLeft") nextIndex = (index + (rtl ? 1 : -1) + enabled.length) % enabled.length;
      else return;

      event.preventDefault();
      enabled[nextIndex]?.focus();
    }

    node.addEventListener("focusin", handleFocus);
    node.addEventListener("keydown", handleKeydown);
    const observer = new MutationObserver(syncTabStops);
    observer.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    syncTabStops();

    return () => {
      observer.disconnect();
      node.removeEventListener("focusin", handleFocus);
      node.removeEventListener("keydown", handleKeydown);
    };
  }

  function navigateFromSubject(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === "ArrowUp" && onprevious) {
      event.preventDefault();
      if (canGoPrevious) onprevious();
    } else if (event.key === "ArrowDown" && onnext) {
      event.preventDefault();
      if (canGoNext) onnext();
    }
  }

  export function focusSubject() {
    readerHeading?.focus({ preventScroll: true });
  }
</script>

{#snippet addressRow(label: string, people: string[], photo: string | null = null, senderClass = "", email?: string | null)}
  <div class="grid grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-2 text-sm">
    <dt class="pt-1 text-muted-foreground">{label}:</dt>
    <dd class="flex flex-wrap gap-x-4 gap-y-2">
      {#each people as person, index (index)}
        <span class="inline-flex min-w-0 items-center gap-2">
          <Avatar.Root class="size-6 shrink-0" aria-hidden="true">
            {#if index === 0 && photo}<Avatar.Image src={photo} alt="" />{/if}
            <Avatar.Fallback class={`text-[10px] ${index === 0 ? senderClass : ""}`}>{senderInitials(person)}</Avatar.Fallback>
          </Avatar.Root>
          <span class="flex min-w-0 flex-wrap gap-x-2">
            <span class="break-all">{person}</span>
            {#if email && email.toLowerCase() !== person.toLowerCase()}
              <span class="break-all text-muted-foreground">{email}</span>
            {/if}
          </span>
        </span>
      {/each}
    </dd>
  </div>
{/snippet}

{#if message}
  <article aria-labelledby="message-subject" class="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    {#if !readerOnly}
    <div role="toolbar" aria-label="Message actions" {@attach messageToolbar} class="flex h-10 shrink-0 items-center justify-between gap-1 bg-background px-3 pt-2 text-muted-foreground" data-tauri-drag-region>
      <div class="flex">
        {#if message.unread}
          <Button data-message-action variant="ghost" size="icon-sm" aria-label="Mark as read" title={modifyTitle ?? "Mark as read"} disabled={busy} onclick={() => onmarkread?.()}><MailOpen /></Button>
        {/if}
        <Button data-message-action variant="ghost" size="icon-sm" aria-label="Archive" title={modifyTitle ?? "Archive"} disabled={busy} onclick={() => onarchive?.()}><Archive /></Button>
        <Button data-message-action variant="ghost" size="icon-sm" aria-label="Delete" title={modifyTitle ?? "Delete"} disabled={busy} onclick={() => ontrash?.()}><Trash2 /></Button>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            data-message-action
            class={buttonVariants({ variant: "ghost", size: "icon-sm" })}
            aria-label="Snooze"
            title={modifyTitle ?? "Snooze"}
            disabled={busy}
          >
            <Clock />
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="start">
            <DropdownMenu.Label>Snooze until</DropdownMenu.Label>
            {#each snoozeOptions as option (option.label)}
              <DropdownMenu.Item onSelect={() => onsnooze?.(snoozeUntil(option.hours))}>{option.label}</DropdownMenu.Item>
            {/each}
          </DropdownMenu.Content>
        </DropdownMenu.Root>
        <Button
          data-message-action
          variant="ghost"
          size="icon-sm"
          aria-label={starred ? "Unstar" : "Star"}
          title={modifyTitle ?? (starred ? "Unstar" : "Star")}
          aria-pressed={starred}
          disabled={busy}
          onclick={() => onstar?.()}
        >
          <Star class={starred ? "fill-current text-amber-500" : ""} />
        </Button>
        <DropdownMenu.Root bind:open={categoryMenuOpen}>
          <DropdownMenu.Trigger
            data-message-action
            class={buttonVariants({ variant: "ghost", size: "icon-sm" })}
            aria-label="Change category"
            title="Change category"
            disabled={busy || categoryPending}
          >
            <Tags />
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="start" class="min-w-48">
            <DropdownMenu.Label>Category</DropdownMenu.Label>
            <DropdownMenu.RadioGroup value={message.category ?? ""}>
              {#each [...categories.filter((category) => category.id !== "uncategorized"), uncategorizedCategory] as category (category.id)}
                <DropdownMenu.RadioItem value={category.id} onSelect={(event) => {
                  event.preventDefault();
                  categoryMenuOpen = false;
                  oncategorychange?.(category.id);
                }}>{category.name}</DropdownMenu.RadioItem>
              {/each}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            data-message-action
            class={buttonVariants({ variant: "ghost", size: "icon-sm" })}
            aria-label="Manage labels"
            title={modifyTitle ?? "Manage labels"}
            disabled={busy}
          >
            <Tag />
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="start" class="min-w-48">
            <DropdownMenu.Label>Labels</DropdownMenu.Label>
            {#if labels.length === 0}
              <DropdownMenu.Item disabled>No labels available</DropdownMenu.Item>
            {:else}
              {#each labels as label (label.id)}
                <DropdownMenu.CheckboxItem
                  checked={activeLabelIds.has(label.id)}
                  onCheckedChange={(checked) => ontogglelabel?.(label.id, checked === true)}
                >
                  {label.name}
                </DropdownMenu.CheckboxItem>
              {/each}
            {/if}
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      </div>
      <div class="flex">
        <Button data-message-action variant="ghost" size="icon-sm" aria-label="Previous message" disabled={!canGoPrevious} onclick={() => onprevious?.()}><ChevronUp /></Button>
        <Button data-message-action variant="ghost" size="icon-sm" aria-label="Next message" disabled={!canGoNext} onclick={() => onnext?.()}><ChevronDown /></Button>
      </div>
    </div>
    {/if}
    <div class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto max-w-4xl p-3 sm:p-5">
      <header class="grid gap-4 px-6 pt-6">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions (the subject receives focus when opening a message) -->
          <h1 id="message-subject" tabindex="-1" bind:this={readerHeading} aria-keyshortcuts={onprevious && onnext ? "ArrowUp ArrowDown" : undefined} onkeydown={navigateFromSubject} class="min-w-0 text-2xl font-medium tracking-normal break-words">{message.subject}</h1>
          <div class="flex min-w-0 flex-wrap gap-2">
            {#if singleLabel}
              {#if message.category && message.category !== "uncategorized"}
                <MessageCategoryBadge category={message.category} {categories} />
              {:else if message.label}
                <Badge variant="secondary" class={sampleLabels[message.label]}>{message.label}</Badge>
              {:else if appliedLabels[0]}
                <Badge variant="outline">{appliedLabels[0].name}</Badge>
              {/if}
            {:else}
            <MessageCategoryBadge category={message.category} {categories} fallback={!message.label && appliedLabels.length === 0 ? folderLabel : undefined} />
            {#if message.label}<Badge variant="secondary" class={sampleLabels[message.label]}>{message.label}</Badge>{/if}
            {#each appliedLabels.slice(0, visibleLabelCount) as label (label.id)}
              <Badge variant="outline">{label.name}</Badge>
            {/each}
            {#if overflowLabels.length}
              {#key messageId}
                <HoverCard.Root openDelay={150}>
                  <HoverCard.Trigger>
                    {#snippet child({ props })}
                      <Button {...props} variant="outline" size="sm" class="h-5 rounded-full px-2 text-xs" aria-label={`Show ${overflowLabels.length} more labels`}>
                        +{overflowLabels.length} more
                      </Button>
                    {/snippet}
                  </HoverCard.Trigger>
                  <HoverCard.Portal>
                    <HoverCard.Content align="start" sideOffset={6} class="z-50 flex max-h-64 max-w-xs flex-wrap gap-2 overflow-y-auto rounded-md border bg-popover p-3 text-popover-foreground shadow-md">
                      {#each overflowLabels as label (label.id)}
                        <Badge variant="outline" class="h-auto whitespace-normal break-all">{label.name}</Badge>
                      {/each}
                    </HoverCard.Content>
                  </HoverCard.Portal>
                </HoverCard.Root>
              {/key}
            {/if}
            {/if}
          </div>
        </div>
        {#key messageId}
          <Collapsible.Root>
            <div class="flex items-start gap-3">
              <Avatar.Root class="self-center" aria-hidden="true">
                {#if senderPhoto}<Avatar.Image src={senderPhoto} alt="" />{/if}
                <Avatar.Fallback class={senderColorClass(message.sender, message.senderEmail)}>{senderInitials(message.sender)}</Avatar.Fallback>
              </Avatar.Root>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  <p class="min-w-0 break-words font-semibold">{message.sender}</p>
                  {#if message.senderEmail && message.senderEmail.toLowerCase() !== message.sender.toLowerCase()}
                    <Tooltip.Provider>
                      <Tooltip.Root>
                        <Tooltip.Trigger>
                          {#snippet child({ props })}
                            <button {...props} type="button" class="shrink-0 rounded text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2" aria-label="Sender email">
                              <Info class="size-4" aria-hidden="true" />
                            </button>
                          {/snippet}
                        </Tooltip.Trigger>
                        <Tooltip.Content class="max-w-72 break-all">{message.senderEmail}</Tooltip.Content>
                      </Tooltip.Root>
                    </Tooltip.Provider>
                  {/if}
                </div>
                <Collapsible.Trigger class="flex max-w-full items-center gap-1 rounded text-left text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2">
                  <span class="truncate">To {(message.to ?? ["Me"]).join(", ")}</span>
                  <ChevronDown size={14} class="shrink-0" aria-hidden="true" />
                </Collapsible.Trigger>
              </div>
              <time class="shrink-0 pt-1 text-xs text-muted-foreground">{formatReceived(message.receivedAt)}</time>
            </div>
            <Collapsible.Content>
              <dl class="mt-3 space-y-2 rounded-lg border p-3">
                {@render addressRow("From", [message.sender], senderPhoto, senderColorClass(message.sender, message.senderEmail), message.senderEmail)}
                {@render addressRow("To", message.to ?? ["Me"])}
                {#if message.cc?.length}{@render addressRow("CC", message.cc)}{/if}
                {#if message.replyTo?.length}{@render addressRow("Reply-To", message.replyTo)}{/if}
              </dl>
            </Collapsible.Content>
          </Collapsible.Root>
        {/key}
      </header>
      <section aria-label="Message body" class="px-6 py-7">
        {#if categoryError}
          <p class="mb-4 text-sm text-destructive" role="status">Could not update category. {categoryError}</p>
        {/if}
        {#if readStatus}
          <p class="mb-4 text-sm text-destructive" role="status">{readStatus}</p>
        {/if}
        {#if bodyLoading}
          <div aria-busy="true" class="grid gap-3">
            <span class="sr-only" role="status">Loading message</span>
            <Skeleton class="h-4 w-full" />
            <Skeleton class="h-4 w-[92%]" />
            <Skeleton class="h-4 w-[88%]" />
            <Skeleton class="h-4 w-[74%]" />
            <Skeleton class="mt-2 h-4 w-full" />
            <Skeleton class="h-4 w-[90%]" />
            <Skeleton class="h-4 w-[64%]" />
            <Skeleton class="mt-2 h-4 w-[86%]" />
            <Skeleton class="h-4 w-[48%]" />
          </div>
        {:else if readerStatus}
          <p class="text-sm text-muted-foreground" role="status">{readerStatus}</p>
        {:else if readingSettings.plainText}
          <PlainMessageBody text={plainBody} {textScale} />
        {:else if message.html}
          {#key JSON.stringify([mailboxId, messageId, message.html, textScale, privacySettings.remoteImages])}
            <EmailBody html={message.html} {textScale} autoLoadImages={privacySettings.remoteImages === "proxy"} />
          {/key}
        {:else}
          <PlainMessageBody text={message.body ?? message.preview} {textScale} />
        {/if}
        {#if message.attachments?.length}
          <ul aria-label="Attachments" class="mt-4 flex flex-wrap gap-2">
            {#each message.attachments as filename (filename)}
              <li><Badge variant="outline"><Paperclip aria-hidden="true" />{filename}</Badge></li>
            {/each}
          </ul>
        {/if}
      </section>
      {#if readingSettings.conversationView && mailboxId && messageId && folder !== "drafts"}
        {#key JSON.stringify([mailboxId, messageId])}
          <ReaderConversation {mailboxId} {messageId} {textScale} />
        {/key}
      {/if}
      {#if !readerOnly}
      <footer class="flex gap-2 px-6 pb-8">
        <Button variant="outline" title={sendTitle ?? "Reply"} disabled={busy} onclick={() => onreply?.()}><Reply /> Reply</Button>
        <Button variant="outline" title={sendTitle ?? "Forward"} disabled={busy} onclick={() => onforward?.()}><Forward /> Forward</Button>
      </footer>
      {/if}
    </div>
    </div>
  </article>
{:else if showEmpty}
  <MailEmptyState
    icon={isDrafts ? FileText : Mail}
    title={isDrafts ? "Your draft space" : "Your reading space"}
    description={isDrafts ? "Select a draft to edit it here." : "Select an email to read it here."}
    class="h-full"
  />
{/if}
