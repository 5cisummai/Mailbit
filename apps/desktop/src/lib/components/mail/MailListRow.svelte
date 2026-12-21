<script lang="ts">
  import { timeZonePreference } from "$lib/settings/time-zone.svelte";
  import type { Snippet } from "svelte";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import * as Avatar from "$lib/components/ui/avatar";
  import { uiSettings } from "$lib/settings/ui.svelte";
  import { Badge } from "$lib/components/ui/badge";
  import CheckIcon from "@lucide/svelte/icons/check";
  import { Ellipsis, Paperclip } from "@lucide/svelte";
  import type { MailFolder } from "./folders";
  import AttachmentChips from "./AttachmentChips.svelte";
  import MessageCategoryBadge from "./MessageCategoryBadge.svelte";
  import { senderColorClass } from "./sender-colors";
  import { categoryDefinitions, type CategoryDefinition } from "$lib/settings/categorization";
  import {
    formatReceived,
    hasAttachments,
    listCorrespondent,
    sampleLabels,
    senderInitials,
    type Message,
    type MessageEntry,
  } from "./types";

  let {
    message,
    index,
    visibleFields,
    focused = false,
    tabIndex = -1,
    senderPhoto = null,
    selectable = true,
    interactive = true,
    checked = false,
    emptyFolder,
    mailboxId,
    categories = categoryDefinitions,
    keyboardHelpId,
    menuOpen = false,
    rowMenu,
    onRowFocus = () => {},
    onCheckedChange = () => {},
    onMenuOpenChange = () => {},
    onRowKeydown = () => {},
    onOpen = () => {},
    onMenuCloseAutoFocus = () => {},
  }: {
    message: Message;
    index: number;
    visibleFields: string[];
    focused?: boolean;
    tabIndex?: number;
    senderPhoto?: string | null;
    selectable?: boolean;
    interactive?: boolean;
    checked?: boolean;
    emptyFolder: MailFolder;
    mailboxId?: string;
    categories?: CategoryDefinition[];
    keyboardHelpId?: string;
    menuOpen?: boolean;
    rowMenu?: Snippet<[MessageEntry]>;
    onRowFocus?: (id: string) => void;
    onCheckedChange?: (id: string, checked: boolean, extend?: boolean) => void;
    onMenuOpenChange?: (open: boolean) => void;
    onRowKeydown?: (event: KeyboardEvent, id: string) => void;
    onOpen?: (event: MouseEvent & { currentTarget: HTMLButtonElement }, index: number) => void;
    onMenuCloseAutoFocus?: (event: Event, id: string) => void;
  } = $props();

  // A native checkbox change event does not include modifier keys.
  let shiftSelectPending = false;

  const comfortable = $derived(uiSettings.mailListDensity === "comfortable");
  const junkText = $derived(emptyFolder.id === "spam" ? "text-[#8e775f] dark:text-[#c8a265]" : "");
  const preview = $derived(message.preview?.trim() ?? "");
  const showSnippet = $derived(uiSettings.mailListSnippets.checked);
  const expandedAttachments = $derived(
    uiSettings.mailListDensity !== "compact"
      && visibleFields.includes("attachments")
      && hasAttachments(message),
  );
  const correspondent = $derived(listCorrespondent(message, emptyFolder.id));
</script>

{#snippet comfortableBody()}
  <span class={["mt-3 size-1.5 shrink-0 rounded-full", { "bg-primary": message.unread }]} aria-hidden="true"></span>
  {#if message.unread}<span class="sr-only">Unread</span>{/if}
  {#if visibleFields.includes("sender")}
    {#if uiSettings.mailListAvatars === "always" || (uiSettings.mailListAvatars === "photos" && senderPhoto)}
      <Avatar.Root size="default" class="size-8 shrink-0" aria-hidden="true">
        {#if senderPhoto}
          <Avatar.Image src={senderPhoto} alt="" />
        {/if}
        {#if uiSettings.mailListAvatars === "always"}
          <Avatar.Fallback class={["text-xs", senderColorClass(correspondent.label, correspondent.email)]}>
            {senderInitials(correspondent.label)}
          </Avatar.Fallback>
        {/if}
      </Avatar.Root>
    {/if}
  {/if}
  <span class="flex min-w-0 flex-1 flex-col gap-0.5">
    <span class="flex min-w-0 items-center gap-2">
      {#if visibleFields.includes("sender")}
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
          <span class={["invisible max-w-[40%] shrink-0 truncate", { "font-medium": message.unread }]} aria-hidden="true">{correspondent.label}</span>
        {/if}
        <span class="min-w-0 flex-1">
          {#key JSON.stringify([message.mailboxId, message.id])}
            <AttachmentChips mailboxId={message.mailboxId ?? mailboxId} messageId={message.id} draft={emptyFolder.id === "drafts"} names={message.attachments} />
          {/key}
        </span>
      </span>
    {/if}
  </span>
{/snippet}

{#snippet compactBody()}
  <span class="flex w-full min-w-0 items-center gap-2">
    <span class={["size-1.5 shrink-0 rounded-full", { "bg-primary": message.unread }]} aria-hidden="true"></span>
    {#if message.unread}<span class="sr-only">Unread</span>{/if}
    {#if visibleFields.includes("sender")}
      <span class={["hidden min-w-0 flex-[0_1_20%] max-w-60 items-center gap-1.5 sm:inline-flex", junkText || "text-muted-foreground"]}>
        {#if uiSettings.mailListAvatars === "always" || (uiSettings.mailListAvatars === "photos" && senderPhoto)}
          <Avatar.Root size="sm" class="size-5 shrink-0" aria-hidden="true">
            {#if senderPhoto}
              <Avatar.Image src={senderPhoto} alt="" />
            {/if}
            {#if uiSettings.mailListAvatars === "always"}
              <Avatar.Fallback class={["text-[9px]", senderColorClass(correspondent.label, correspondent.email)]}>
                {senderInitials(correspondent.label)}
              </Avatar.Fallback>
            {/if}
          </Avatar.Root>
        {/if}
        <span class="min-w-0 flex-1 truncate" title={correspondent.label}>{correspondent.label}</span>
      </span>
    {/if}
    <span class={["min-w-0 flex-1 truncate", junkText, { "font-medium": message.unread }]}>
      {message.subject}
      {#if showSnippet && preview}
        <span class={junkText || "font-normal text-muted-foreground"}> - {preview}</span>
      {/if}
    </span>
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
    {#if visibleFields.includes("time")}<span class="w-16 shrink-0 text-right text-xs text-muted-foreground">{formatReceived(message.receivedAt, timeZonePreference.timeZone)}</span>{/if}
  </span>
  {#if expandedAttachments}
    <span class="mt-2 flex w-full min-w-0 items-start gap-2">
      <span class="w-1.5 shrink-0" aria-hidden="true"></span>
      {#if visibleFields.includes("sender")}
        <span class="hidden flex-[0_1_20%] max-w-60 sm:inline-block" aria-hidden="true"></span>
      {/if}
      <span class="min-w-0 flex-1">
        {#key JSON.stringify([message.mailboxId, message.id])}
          <AttachmentChips mailboxId={message.mailboxId ?? mailboxId} messageId={message.id} draft={emptyFolder.id === "drafts"} names={message.attachments} />
        {/key}
      </span>
    </span>
  {/if}
{/snippet}

{#if interactive && selectable}
  <span class={["relative size-4 shrink-0 pointer-fine:opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-checked:opacity-100", comfortable ? "mt-2.5" : expandedAttachments && "mt-0.5"]}>
    <input
      type="checkbox"
      tabindex={tabIndex}
      class="peer block size-4 appearance-none rounded-[4px] border border-input checked:border-primary checked:bg-primary focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring/50 dark:bg-input/30 dark:checked:bg-primary forced-colors:appearance-auto"
      aria-label={`Select ${message.subject}`}
      {checked}
      onfocus={() => onRowFocus(message.id)}
      onpointerdown={(event) => {
        shiftSelectPending = event.shiftKey;
      }}
      onchange={(event) => {
        const extend = shiftSelectPending;
        shiftSelectPending = false;
        onCheckedChange(message.id, event.currentTarget.checked, extend);
      }}
      onkeydown={(event) => {
        if (event.shiftKey && event.key === " ") {
          event.preventDefault();
          if (!event.repeat) onCheckedChange(message.id, !checked, true);
        } else {
          onRowKeydown(event, message.id);
        }
      }}
    />
    <CheckIcon aria-hidden="true" class="pointer-events-none absolute inset-px hidden size-3.5 text-primary-foreground peer-checked:block forced-colors:peer-checked:hidden" />
  </span>
{/if}
{#if comfortable}
  {#if interactive}
    <button
      id={`open-message-${index}`}
      type="button"
      data-message-row
      tabindex={tabIndex}
      onfocus={() => onRowFocus(message.id)}
      aria-current={focused ? "true" : undefined}
      aria-describedby={keyboardHelpId}
      class="flex min-w-0 flex-1 items-start gap-3 rounded text-left focus-visible:outline-2"
      onkeydown={(event) => onRowKeydown(event, message.id)}
      onclick={(event) => onOpen(event, index)}
    >
      {@render comfortableBody()}
    </button>
  {:else}
    <div
      data-message-row
      aria-current={focused ? "true" : undefined}
      class="flex min-w-0 flex-1 items-start gap-3 rounded text-left"
    >
      {@render comfortableBody()}
    </div>
  {/if}
{:else}
  {#if interactive}
    <button
      id={`open-message-${index}`}
      type="button"
      data-message-row
      tabindex={tabIndex}
      onfocus={() => onRowFocus(message.id)}
      aria-current={focused ? "true" : undefined}
      aria-describedby={keyboardHelpId}
      class="flex min-w-0 flex-1 flex-col rounded text-left focus-visible:outline-2"
      onkeydown={(event) => onRowKeydown(event, message.id)}
      onclick={(event) => onOpen(event, index)}
    >
      {@render compactBody()}
    </button>
  {:else}
    <div
      data-message-row
      aria-current={focused ? "true" : undefined}
      class="flex min-w-0 flex-1 flex-col rounded text-left"
    >
      {@render compactBody()}
    </div>
  {/if}
{/if}
{#if interactive && rowMenu}
  <DropdownMenu.Root open={menuOpen} onOpenChange={onMenuOpenChange}>
    <DropdownMenu.Trigger
      data-row-actions
      tabindex={tabIndex}
      aria-label={`Actions for ${message.subject}`}
      class={["flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-muted focus-visible:outline-2 pointer-fine:opacity-0 group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100", !comfortable && expandedAttachments && "self-center"]}
      onfocus={() => onRowFocus(message.id)}
    ><Ellipsis size={16} aria-hidden="true" /></DropdownMenu.Trigger>
    <DropdownMenu.Content class="w-52" onCloseAutoFocus={(event) => onMenuCloseAutoFocus(event, message.id)}>
      {@render rowMenu({ message, index })}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/if}
