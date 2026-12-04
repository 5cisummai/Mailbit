<script lang="ts">
  import * as Collapsible from "$lib/components/ui/collapsible";
  import { browser } from "$app/environment";
  import { goto } from "$app/navigation";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import { Button, buttonVariants } from "$lib/components/ui/button";
  import * as Avatar from "$lib/components/ui/avatar";
  import { Badge } from "$lib/components/ui/badge";
  import { Checkbox } from "$lib/components/ui/checkbox";
  import { MediaQuery, SvelteSet } from "svelte/reactivity";
  import * as Command from "$lib/components/ui/command";
  import { uiSettings } from "$lib/settings/ui.svelte";
  import { onMount, tick } from "svelte";
  import { ApiError, hasSession, request } from "$lib/api";
  import * as Resizable from "$lib/components/ui/resizable";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import { Inbox, Send, FileText, Archive, Search, Mail, SquarePen, Star, Trash2, Navigation, Clock, History, CircleAlert, Paperclip, Settings, ArrowLeft, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Reply, Forward, ListFilter, Ellipsis, SlidersHorizontal, MailOpen, Tag, List, Layers, ArrowDownWideNarrow, ArrowUpNarrowWide, UserRound, Type, RotateCcw, Columns2, PanelTop } from "@lucide/svelte";

  const sampleLabels = {
    Design: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
    Projects: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
    Personal: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
    Finance: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    Updates: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  };

  type Message = {
    sender: string;
    to?: string[];
    cc?: string[];
    replyTo?: string[];
    subject: string;
    preview: string;
    html?: string;
    receivedAt: Date;
    unread: boolean;
    label: keyof typeof sampleLabels;
    attachments?: string[];
  };

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thisWeek = daysFrom(today, -((today.getDay() + 6) % 7));
  const lastWeek = daysFrom(thisWeek, -7);
  const thisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const timeGroups = ["Today", "This week", "Last week", "Earlier this month", "Last month", "Earlier"];

  function daysFrom(date: Date, offset: number) {
    const result = new Date(date);
    result.setDate(result.getDate() + offset);
    return result;
  }

  function timeGroup(receivedAt: Date) {
    if (receivedAt >= today) return "Today";
    if (receivedAt >= thisWeek) return "This week";
    if (receivedAt >= lastWeek) return "Last week";
    if (receivedAt >= thisMonth) return "Earlier this month";
    if (receivedAt >= lastMonth) return "Last month";
    return "Earlier";
  }

  function formatReceived(receivedAt: Date) {
    return new Intl.DateTimeFormat(undefined, receivedAt >= today
      ? { hour: "numeric", minute: "2-digit" }
      : { month: "short", day: "numeric" }
    ).format(receivedAt);
  }

  // Mailbox and message routes do not have a response contract yet.
  const messages: Message[] = [];
  let mailboxStatus = $state("Loading your mailbox…");

  onMount(async () => {
    if (!hasSession()) {
      await goto("/");
      return;
    }
    try {
      const session = await request<{ user: unknown } | null>("/api/auth/get-session");
      if (!session?.user) {
        await goto("/");
        return;
      }
      await request("/v1/mailboxes");
      mailboxStatus = "No mailboxes are connected yet.";
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await goto("/");
      } else if (error instanceof ApiError && error.status === 501) {
        mailboxStatus = "Mailbox access is not available yet.";
      } else {
        mailboxStatus = error instanceof Error ? error.message : "Could not load your mailbox.";
      }
    }
  });

  const filters = {
    all: { label: "All messages", icon: Inbox },
    unread: { label: "Unread", icon: Mail },
    read: { label: "Read", icon: MailOpen },
  };
  const groupingOptions = {
    status: { label: "Read status", icon: Layers },
    label: { label: "Label", icon: Tag },
    time: { label: "Time", icon: Clock },
    none: { label: "None", icon: List },
  };
  const sortOptions = {
    newest: { label: "Newest first", icon: ArrowDownWideNarrow },
    oldest: { label: "Oldest first", icon: ArrowUpNarrowWide },
    sender: { label: "Sender", icon: UserRound },
    subject: { label: "Subject", icon: Type },
  };
  const rowFields = {
    sender: { label: "Sender", icon: UserRound },
    labels: { label: "Labels", icon: Tag },
    attachments: { label: "Attachments", icon: Paperclip },
    time: { label: "Received time", icon: Clock },
  };

  const inboxViewStorageKey = "mailbit.ui.inboxFilters";
  const defaultInboxView = {
    mailFilter: "all",
    labelFilter: [] as string[],
    attachmentsOnly: false,
    grouping: "status",
  };

  function loadInboxView() {
    if (!browser) return defaultInboxView;
    try {
      const raw = localStorage.getItem(inboxViewStorageKey);
      const saved = raw === null ? null : JSON.parse(raw);
      if (!saved || typeof saved !== "object") return defaultInboxView;
      return {
        mailFilter: typeof saved.mailFilter === "string" && Object.hasOwn(filters, saved.mailFilter)
          ? saved.mailFilter : defaultInboxView.mailFilter,
        labelFilter: Array.isArray(saved.labelFilter)
          ? saved.labelFilter.filter((label: unknown) => typeof label === "string" && Object.hasOwn(sampleLabels, label))
          : defaultInboxView.labelFilter,
        attachmentsOnly: saved.attachmentsOnly === true,
        grouping: typeof saved.grouping === "string" && Object.hasOwn(groupingOptions, saved.grouping)
          ? saved.grouping : defaultInboxView.grouping,
      };
    } catch {
      return defaultInboxView;
    }
  }

  const inboxView = loadInboxView();
  let mailFilter = $state(inboxView.mailFilter);
  let labelFilter = $state<string[]>(inboxView.labelFilter);
  let attachmentsOnly = $state(inboxView.attachmentsOnly);
  let grouping = $state(inboxView.grouping);

  $effect(() => {
    const saved = JSON.stringify({ mailFilter, labelFilter, attachmentsOnly, grouping });
    try {
      localStorage.setItem(inboxViewStorageKey, saved);
    } catch {
      // Keep the current settings usable when storage is unavailable.
    }
  });

  let sortOrder = $state("newest");
  let visibleFields = $state(Object.keys(rowFields));
  const hasFilters = $derived(mailFilter !== "all" || labelFilter.length > 0 || attachmentsOnly);

  type MessageEntry = { message: Message; index: number };
  const entries: MessageEntry[] = messages.map((message, index) => ({ message, index }));
  const visibleEntries = $derived.by(() => {
    const result = entries.filter(({ message }) =>
      (mailFilter === "all" || message.unread === (mailFilter === "unread")) &&
      (labelFilter.length === 0 || labelFilter.includes(message.label)) &&
      (!attachmentsOnly || Boolean(message.attachments?.length))
    );
    if (sortOrder === "oldest" || sortOrder === "newest") {
      const direction = sortOrder === "oldest" ? 1 : -1;
      result.sort((a, b) => direction * (+a.message.receivedAt - +b.message.receivedAt));
    }
    if (sortOrder === "sender" || sortOrder === "subject") {
      const field = sortOrder;
      result.sort((a, b) => a.message[field].localeCompare(b.message[field]));
    }
    return result;
  });

  const visibleGroups = $derived.by(() => {
    const labels = grouping === "time"
      ? (sortOrder === "oldest" ? [...timeGroups].reverse() : timeGroups)
      : grouping === "label" ? Object.keys(sampleLabels) : ["Unread", "Read"];
    return labels.map((name) => ({
      name,
      entries: visibleEntries.filter(({ message }) => {
        if (grouping === "time") return timeGroup(message.receivedAt) === name;
        if (grouping === "label") return message.label === name;
        return message.unread === (name === "Unread");
      }),
    })).filter((group) => group.entries.length > 0);
  });

  function clearFilters() {
    mailFilter = "all";
    labelFilter = [];
    attachmentsOnly = false;
  }
  const unreadCount = messages.filter((message) => message.unread).length;
  const checkedMessages = new SvelteSet<string>();
  function setChecked(subject: string, checked: boolean) {
    if (checked) checkedMessages.add(subject);
    else checkedMessages.delete(subject);
  }

  let searchOpen = $state(false);
  let focusedMessage = $state<number | null>(null);
  const activeMessage = $derived(focusedMessage === null ? undefined : messages[focusedMessage]);
  const wideViewport = new MediaQuery("(min-width: 64rem)");
  const splitView = $derived(uiSettings.mailListView === "split" && wideViewport.current);
  let readerHeading: HTMLHeadingElement | undefined = $state();

  async function closeMessage() {
    const index = focusedMessage;
    focusedMessage = null;
    await tick();
    if (index !== null) document.getElementById(`open-message-${index}`)?.focus();
  }

  function handleSearchShortcut(event: KeyboardEvent) {
    if (event.key.toLowerCase() !== "k" || (!event.metaKey && !event.ctrlKey) || event.altKey || event.shiftKey) return;
    event.preventDefault();
    searchOpen = !searchOpen;
  }

  async function revealMessage(index: number) {
    searchOpen = false;
    selectedItem = "Inbox";
    focusedMessage = index;
    await tick();
    const row = document.getElementById(`message-${index}`);
    readerHeading?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }

  const actions = [
    { label: "Compose", icon: SquarePen },
    { label: "Search", icon: Search },
    { label: "Agent", icon: Navigation },
  ];
  const primaryFolders = [{ label: "Reminders", icon: Clock }, { label: "Archive", icon: Archive }];
  const secondaryFolders = [
    { label: "Sent", icon: Send },
    { label: "Starred", icon: Star },
    { label: "Drafts", icon: FileText },
    { label: "All emails", icon: Mail },
    { label: "Backlog", icon: History },
    { label: "Spam", icon: CircleAlert },
    { label: "Trash", icon: Trash2 },
  ];
  let foldersOpen = $state(true);
  let selectedItem = $state("Inbox");
  const isInbox = $derived(selectedItem === "Inbox");

  const minWidth = 160;
  const maxWidth = 320;
  let sidebarWidth = $state(220);
  let sidebarOpen = $state(true);
  let resizing = $state(false);

  function resize(event: PointerEvent) {
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    resizing = true;

    function move(e: PointerEvent) {
      sidebarWidth = Math.min(maxWidth, Math.max(minWidth, e.clientX));
    }

    function stop() {
      resizing = false;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      handle.removeEventListener("lostpointercapture", stop);
    }

    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
    handle.addEventListener("lostpointercapture", stop);
  }

  function resizeWithKeyboard(event: KeyboardEvent) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const delta = event.key === "ArrowLeft" ? -10 : 10;
      sidebarWidth = Math.min(maxWidth, Math.max(minWidth, sidebarWidth + delta));
    }
  }
</script>


{#snippet inboxHeader()}
  <header class="flex h-11 shrink-0 items-center gap-1 border-b px-3" data-tauri-drag-region>
    <div class="flex min-w-0 flex-1 items-center gap-2 max-md:pl-28 {sidebarOpen ? '' : 'pl-28'}" data-tauri-drag-region>
      {#if isInbox && activeMessage && !splitView}
        <Button variant="ghost" size="sm" onclick={closeMessage}><ArrowLeft /> Inbox</Button>
      {:else}
        {#if isInbox}<Inbox size={16} class="pointer-events-none shrink-0 text-muted-foreground" />{/if}
        <span class="pointer-events-none truncate text-sm font-medium">{selectedItem}</span>
      {/if}
    </div>
    {#if isInbox}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          class={buttonVariants({ variant: hasFilters ? "secondary" : "ghost", size: "icon-sm" })}
          aria-label="Filter messages"
          title="Filter messages"
        >
          <ListFilter />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          <DropdownMenu.Label>Read status</DropdownMenu.Label>
          <DropdownMenu.RadioGroup bind:value={mailFilter}>
            {#each Object.entries(filters) as [value, { label, icon: Icon }] (value)}
              <DropdownMenu.RadioItem {value}><Icon class="text-muted-foreground" />{label}</DropdownMenu.RadioItem>
            {/each}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator />
          <DropdownMenu.Label>Labels</DropdownMenu.Label>
          <DropdownMenu.CheckboxGroup bind:value={labelFilter}>
            {#each Object.keys(sampleLabels) as label (label)}
              <DropdownMenu.CheckboxItem value={label}><Tag class="text-muted-foreground" />{label}</DropdownMenu.CheckboxItem>
            {/each}
          </DropdownMenu.CheckboxGroup>
          <DropdownMenu.Separator />
          <DropdownMenu.CheckboxItem bind:checked={attachmentsOnly}><Paperclip class="text-muted-foreground" />Has attachments</DropdownMenu.CheckboxItem>
          <DropdownMenu.Item disabled={!hasFilters} onSelect={clearFilters}><RotateCcw class="text-muted-foreground" />Clear filters</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger class={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Display options" title="Display options">
          <SlidersHorizontal />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          <DropdownMenu.Label>Group by</DropdownMenu.Label>
          <DropdownMenu.RadioGroup bind:value={grouping}>
            {#each Object.entries(groupingOptions) as [value, { label, icon: Icon }] (value)}
              <DropdownMenu.RadioItem {value}><Icon class="text-muted-foreground" />{label}</DropdownMenu.RadioItem>
            {/each}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator />
          <DropdownMenu.Label>Sort by</DropdownMenu.Label>
          <DropdownMenu.RadioGroup bind:value={sortOrder}>
            {#each Object.entries(sortOptions) as [value, { label, icon: Icon }] (value)}
              <DropdownMenu.RadioItem {value}><Icon class="text-muted-foreground" />{label}</DropdownMenu.RadioItem>
            {/each}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator />
          <DropdownMenu.Label>Show in rows</DropdownMenu.Label>
          <DropdownMenu.CheckboxGroup bind:value={visibleFields}>
            {#each Object.entries(rowFields) as [value, { label, icon: Icon }] (value)}
              <DropdownMenu.CheckboxItem {value}><Icon class="text-muted-foreground" />{label}</DropdownMenu.CheckboxItem>
            {/each}
          </DropdownMenu.CheckboxGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    {/if}
    <DropdownMenu.Root>
      <DropdownMenu.Trigger class={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="More options" title="More options">
        <Ellipsis />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        {#if isInbox}
          <DropdownMenu.Item onSelect={() => uiSettings.setMailListView(uiSettings.mailListView === "split" ? "full" : "split")}>
            {#if uiSettings.mailListView === "split"}<PanelTop class="text-muted-foreground" />{:else}<Columns2 class="text-muted-foreground" />{/if}
            {uiSettings.mailListView === "split" ? "Switch to full width" : "Switch to split view"}
          </DropdownMenu.Item>
          <DropdownMenu.Separator />
        {/if}
        <DropdownMenu.Item onSelect={() => goto("/settings")}><Settings class="text-muted-foreground" /> Settings</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </header>
{/snippet}

{#snippet messageRows(items: MessageEntry[], label: string)}
  <ul aria-label={label} class="py-1">
    {#each items as { message, index } (message.subject)}
      <li id={`message-${index}`} class="group flex min-h-10 items-center gap-2 rounded-md px-3 text-sm hover:bg-muted/70" class:bg-muted={checkedMessages.has(message.subject) || focusedMessage === index}>
        <Checkbox
          class="pointer-fine:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=checked]:opacity-100"
          aria-label={`Select ${message.subject}`}
          checked={checkedMessages.has(message.subject)}
          onCheckedChange={(checked) => setChecked(message.subject, checked)}
        />
        <button id={`open-message-${index}`} type="button" class="flex min-w-0 flex-1 items-center gap-2 rounded text-left focus-visible:outline-2" onclick={() => revealMessage(index)}>
          <span class="size-1.5 shrink-0 rounded-full" class:bg-primary={message.unread} aria-hidden="true"></span>
          {#if visibleFields.includes("sender")}<span class="hidden w-24 shrink-0 truncate text-muted-foreground sm:inline">{message.sender}</span>{/if}
          <span class="min-w-0 flex-1 truncate" class:font-medium={message.unread}>{message.subject}</span>
          {#if visibleFields.includes("attachments") && message.attachments?.length}
            <span title={message.attachments.join(", ")} class="hidden shrink-0 text-muted-foreground sm:inline-flex">
              <Paperclip size={13} aria-hidden="true" /><span class="sr-only">Has attachments</span>
            </span>
          {/if}
          {#if visibleFields.includes("labels")}<Badge variant="secondary" class={sampleLabels[message.label]}>{message.label}</Badge>{/if}
          {#if visibleFields.includes("time")}<span class="w-16 shrink-0 text-right text-xs text-muted-foreground">{formatReceived(message.receivedAt)}</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet messageList()}
  <section aria-label="Inbox messages" class="h-full min-w-0 flex-1 overflow-y-auto">
    {#if visibleEntries.length === 0}
      <div class="grid justify-items-center gap-2 p-8 text-sm text-muted-foreground">
        <p>{hasFilters ? "No messages match your filters." : mailboxStatus}</p>
        {#if hasFilters}<Button variant="outline" size="sm" onclick={clearFilters}>Clear filters</Button>{/if}
      </div>
    {:else if grouping === "none"}
      <div class="p-2">{@render messageRows(visibleEntries, "Messages")}</div>
    {:else}
    {#each visibleGroups as group (group.name)}
      <Collapsible.Root open={true} class="px-2 pt-2">
        <Collapsible.Trigger class="group flex h-9 w-full items-center gap-2 rounded-md bg-muted px-3 text-left text-sm font-medium focus-visible:outline-2">
          <ChevronRight size={14} class="text-muted-foreground group-data-[state=open]:rotate-90" />
          {group.name}
          <span class="text-xs font-normal text-muted-foreground tabular-nums">{group.entries.length}</span>
        </Collapsible.Trigger>
        <Collapsible.Content>
          {@render messageRows(group.entries, group.name)}
        </Collapsible.Content>
      </Collapsible.Root>
    {/each}
    {/if}
  </section>
{/snippet}

{#snippet addressRow(label: string, people: string[])}
  <div class="grid grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-2 text-sm">
    <dt class="pt-1 text-muted-foreground">{label}:</dt>
    <dd class="flex flex-wrap gap-x-4 gap-y-2">
      {#each people as person}
        <span class="inline-flex min-w-0 items-center gap-2">
          <Avatar.Root class="size-6 shrink-0" aria-hidden="true">
            <Avatar.Fallback class="text-[10px]">{person.split(" ").slice(0, 2).map((word) => word[0]).join("")}</Avatar.Fallback>
          </Avatar.Root>
          <span class="break-all">{person}</span>
        </span>
      {/each}
    </dd>
  </div>
{/snippet}

{#snippet messageReader()}
  {#if activeMessage}
    {@const position = visibleEntries.findIndex(({ index }) => index === focusedMessage)}
    <article aria-labelledby="message-subject" class="h-full min-w-0 flex-1 overflow-y-auto">
        <div role="group" aria-label="Message actions" class="flex h-11 shrink-0 items-center justify-between gap-1 border-b px-3 text-muted-foreground" data-tauri-drag-region>
          <div class="flex">
            <Button variant="ghost" size="icon-sm" aria-label="Archive" disabled><Archive /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="Delete" disabled><Trash2 /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="Snooze" disabled><Clock /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="Star" disabled><Star /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="Manage labels" disabled><Tag /></Button>
          </div>
          <div class="flex">
            <Button variant="ghost" size="icon-sm" aria-label="Previous message" disabled={position <= 0} onclick={() => revealMessage(visibleEntries[position - 1].index)}><ChevronUp /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="Next message" disabled={position < 0 || position >= visibleEntries.length - 1} onclick={() => revealMessage(visibleEntries[position + 1].index)}><ChevronDown /></Button>
          </div>
        </div>
      <div class="mx-auto max-w-4xl p-3 sm:p-5">
        <header class="grid gap-4 px-6 pt-6">
          <div class="grid gap-2">
            <h1 id="message-subject" tabindex="-1" bind:this={readerHeading} class="text-2xl font-semibold tracking-tight">{activeMessage.subject}</h1>
            <div class="flex flex-wrap gap-2">
              <Badge variant="secondary">Inbox</Badge>
              <Badge variant="secondary" class={sampleLabels[activeMessage.label]}>{activeMessage.label}</Badge>
            </div>
          </div>
          {#key focusedMessage}
            <Collapsible.Root>
              <div class="flex items-start gap-3">
                <Avatar.Root aria-hidden="true"><Avatar.Fallback>{activeMessage.sender.split(" ").slice(0, 2).map((word) => word[0]).join("")}</Avatar.Fallback></Avatar.Root>
                <div class="min-w-0 flex-1">
                  <p class="font-semibold">{activeMessage.sender}</p>
                  <Collapsible.Trigger class="flex max-w-full items-center gap-1 rounded text-left text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2">
                    <span class="truncate">To {(activeMessage.to ?? ["Me"]).join(", ")}</span>
                    <ChevronDown size={14} class="shrink-0" aria-hidden="true" />
                  </Collapsible.Trigger>
                </div>
                <time class="shrink-0 pt-1 text-xs text-muted-foreground">{formatReceived(activeMessage.receivedAt)}</time>
              </div>
              <Collapsible.Content>
                <dl class="mt-3 space-y-2 rounded-lg border p-3">
                  {@render addressRow("From", [activeMessage.sender])}
                  {@render addressRow("To", activeMessage.to ?? ["Me"])}
                  {#if activeMessage.cc?.length}{@render addressRow("CC", activeMessage.cc)}{/if}
                  {#if activeMessage.replyTo?.length}{@render addressRow("Reply-To", activeMessage.replyTo)}{/if}
                </dl>
              </Collapsible.Content>
            </Collapsible.Root>
          {/key}
        </header>
        <section aria-label="Message body" class="px-6 py-7">
          {#if activeMessage.html}
            <iframe
              title="HTML message body"
              sandbox=""
              class="h-96 w-full border-0"
              srcdoc={`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'"><style>:root { color-scheme: light dark; } body { margin: 0; font: 14px/1.6 system-ui, sans-serif; overflow-wrap: anywhere; } h2:first-child { margin-top: 0; }</style></head><body>${activeMessage.html}</body></html>`}
            ></iframe>
          {:else}
            <p class="whitespace-pre-wrap text-sm leading-7">{activeMessage.preview}</p>
          {/if}
          {#if activeMessage.attachments?.length}
            <ul aria-label="Attachments" class="mt-4 flex flex-wrap gap-2">
              {#each activeMessage.attachments as filename (filename)}
                <li><Badge variant="outline"><Paperclip aria-hidden="true" />{filename}</Badge></li>
              {/each}
            </ul>
          {/if}
        </section>
        <footer class="flex gap-2 px-6 pb-8">
          <Button variant="outline" disabled><Reply /> Reply</Button>
          <Button variant="outline" disabled><Forward /> Forward</Button>
        </footer>
      </div>
    </article>
  {:else if splitView}
    <div class="grid h-full place-items-center text-sm text-muted-foreground">Select an email to read it.</div>
  {/if}
{/snippet}

<svelte:window onkeydown={handleSearchShortcut} />

<svelte:head><title>Mailbit</title></svelte:head>

<Sidebar.Provider
  bind:open={sidebarOpen}
  style="--sidebar-width: {sidebarWidth}px;"
  class={[
    "relative h-svh overflow-hidden",
    "has-data-[variant=inset]:bg-transparent",
    resizing && "[&_[data-slot=sidebar-gap]]:transition-none [&_[data-slot=sidebar-container]]:transition-none",
  ].filter(Boolean).join(" ")}
>
  <Sidebar.Root variant="inset" class="bg-transparent motion-reduce:transition-none">
    <div class="h-8 shrink-0 select-none" data-tauri-drag-region aria-hidden="true"></div>
    <Sidebar.Content class="gap-0 px-2 pt-5">
      <Sidebar.Group class="p-0">
        <Sidebar.GroupContent>
          <Sidebar.Menu aria-label="Actions" class="gap-0">
            {#each actions as action (action.label)}
              <Sidebar.MenuItem>
                <Sidebar.MenuButton class="h-9 gap-3 px-2 text-muted-foreground data-active:text-sidebar-foreground hover:bg-black/8 dark:hover:bg-white/10 data-active:bg-black/12 dark:data-active:bg-white/16 data-active:hover:bg-black/12 dark:data-active:hover:bg-white/16" isActive={selectedItem === action.label} aria-pressed={selectedItem === action.label} onclick={() => action.label === "Search" ? searchOpen = true : selectedItem = action.label}>
                  <action.icon />
                  <span>{action.label}</span>
                </Sidebar.MenuButton>
              </Sidebar.MenuItem>
            {/each}
          </Sidebar.Menu>
        </Sidebar.GroupContent>
      </Sidebar.Group>
      <Sidebar.Group class="p-0 pt-7">
        <Sidebar.GroupLabel class="h-8 px-2 text-xs font-medium text-muted-foreground">Mailbox</Sidebar.GroupLabel>
        <Sidebar.GroupContent>
          <Sidebar.Menu class="gap-0">
            <Sidebar.MenuItem>
              <Sidebar.MenuButton isActive={selectedItem === "Inbox"} aria-pressed={selectedItem === "Inbox"} onclick={() => selectedItem = "Inbox"} class="h-9 gap-3 px-2 text-muted-foreground data-active:text-sidebar-foreground hover:bg-black/8 dark:hover:bg-white/10 data-active:bg-black/12 dark:data-active:bg-white/16 data-active:hover:bg-black/12 dark:data-active:hover:bg-white/16">
                <Inbox /><span>Inbox</span>
                <span class="ml-auto text-xs font-normal text-muted-foreground tabular-nums">{unreadCount}</span>
              </Sidebar.MenuButton>
            </Sidebar.MenuItem>
            {#each primaryFolders as folder (folder.label)}
              <Sidebar.MenuItem><Sidebar.MenuButton class="h-9 gap-3 px-2 text-muted-foreground data-active:text-sidebar-foreground hover:bg-black/8 dark:hover:bg-white/10 data-active:bg-black/12 dark:data-active:bg-white/16 data-active:hover:bg-black/12 dark:data-active:hover:bg-white/16" isActive={selectedItem === folder.label} aria-pressed={selectedItem === folder.label} onclick={() => selectedItem = folder.label}><folder.icon /><span>{folder.label}</span></Sidebar.MenuButton></Sidebar.MenuItem>
            {/each}
          </Sidebar.Menu>
          <Collapsible.Root bind:open={foldersOpen}>
            <Collapsible.Trigger class="my-1 h-8 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2">
              {foldersOpen ? "Show less" : "Show more"}
            </Collapsible.Trigger>
            <Collapsible.Content>
              <Sidebar.Menu class="gap-0">
                {#each secondaryFolders as folder (folder.label)}
                  <Sidebar.MenuItem><Sidebar.MenuButton class="h-9 gap-3 px-2 text-muted-foreground data-active:text-sidebar-foreground hover:bg-black/8 dark:hover:bg-white/10 data-active:bg-black/12 dark:data-active:bg-white/16 data-active:hover:bg-black/12 dark:data-active:hover:bg-white/16" isActive={selectedItem === folder.label} aria-pressed={selectedItem === folder.label} onclick={() => selectedItem = folder.label}><folder.icon /><span>{folder.label}</span></Sidebar.MenuButton></Sidebar.MenuItem>
                {/each}
              </Sidebar.Menu>
            </Collapsible.Content>
          </Collapsible.Root>
        </Sidebar.GroupContent>
      </Sidebar.Group>
    </Sidebar.Content>
    <Sidebar.Footer>
      <Sidebar.Menu>
        <Sidebar.MenuItem>
          <Sidebar.MenuButton class="h-9 gap-3 px-2 text-muted-foreground hover:bg-black/8 dark:hover:bg-white/10">
            {#snippet child({ props })}
              <a href="/settings" {...props}><Settings /><span>Settings</span></a>
            {/snippet}
          </Sidebar.MenuButton>
        </Sidebar.MenuItem>
      </Sidebar.Menu>
    </Sidebar.Footer>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="absolute inset-y-0 -right-1 z-10 w-2 touch-none cursor-col-resize focus-visible:outline-2 focus-visible:outline-ring"
      role="separator"
      aria-label="Resize sidebar"
      aria-orientation="vertical"
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={sidebarWidth}
      tabindex="0"
      onpointerdown={resize}
      onkeydown={resizeWithKeyboard}
    ></div>
  </Sidebar.Root>
  <Sidebar.Inset class="min-h-0 min-w-0 overflow-hidden border border-border/70 text-foreground md:peer-data-[variant=inset]:mt-0 md:peer-data-[variant=inset]:mb-0 md:peer-data-[variant=inset]:mr-0 md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-0">
    {#if !isInbox || !splitView}
      {@render inboxHeader()}
    {/if}
    {#if isInbox}
      <div class="flex min-h-0 min-w-0 flex-1">
        {#if splitView}
          <Resizable.PaneGroup direction="horizontal">
            <Resizable.Pane defaultSize={46} minSize={25}>
              <div class="flex h-full min-w-0 flex-col">
                {@render inboxHeader()}
                <div class="min-h-0 flex-1">
                  {@render messageList()}
                </div>
              </div>
            </Resizable.Pane>
            <Resizable.Handle withHandle aria-label="Resize inbox and message reader" />
            <Resizable.Pane defaultSize={54} minSize={30}>
              {@render messageReader()}
            </Resizable.Pane>
          </Resizable.PaneGroup>
        {:else if activeMessage}
          {@render messageReader()}
        {:else}
          {@render messageList()}
        {/if}
      </div>
    {:else}
      <div aria-live="polite" class="grid min-h-0 flex-1 place-content-center gap-1 text-center">
        <h1 class="text-sm font-medium">{selectedItem}</h1>
        <p class="text-xs text-muted-foreground">This view isn’t available yet.</p>
      </div>
    {/if}
  </Sidebar.Inset>
  <div class="fixed top-2 left-[92px] z-20 flex text-muted-foreground">
    <Sidebar.Trigger class="text-muted-foreground aria-expanded:bg-transparent aria-expanded:text-muted-foreground" aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"} aria-expanded={sidebarOpen} />
    <Button variant="ghost" size="icon-sm" aria-label="Go back" onclick={() => history.back()}><ChevronLeft /></Button>
    <Button variant="ghost" size="icon-sm" aria-label="Go forward" onclick={() => history.forward()}><ChevronRight /></Button>
  </div>
</Sidebar.Provider>

<Command.Dialog bind:open={searchOpen} title="Search Mailbit" description="Find emails or jump to a mailbox folder.">
  <Command.Input placeholder="Search emails, senders, labels, or folders…" />
  <Command.List>
    <Command.Empty>No results found.</Command.Empty>
    <Command.Group heading="Emails">
      {#each messages as message, index (message.subject)}
        <Command.Item
          value={`message-${index}`}
          keywords={[message.sender, message.subject, message.preview, message.label, ...(message.attachments ?? [])]}
          onSelect={() => revealMessage(index)}
        >
          <Mail />
          <div class="min-w-0">
            <div class="truncate">{message.subject}</div>
            <div class="truncate text-xs text-muted-foreground">{message.sender} · {message.label}</div>
          </div>
        </Command.Item>
      {/each}
    </Command.Group>
    <Command.Group heading="Folders">
      {#each [{ label: "Inbox", icon: Inbox }, ...primaryFolders, ...secondaryFolders] as folder (folder.label)}
        <Command.Item value={folder.label} onSelect={() => { selectedItem = folder.label; searchOpen = false; }}>
          <folder.icon />
          <span>{folder.label}</span>
        </Command.Item>
      {/each}
    </Command.Group>
  </Command.List>
</Command.Dialog>
