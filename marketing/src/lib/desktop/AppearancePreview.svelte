<script lang="ts">
  import { ArrowLeft, Inbox, Layers, ListFilter, RefreshCw, Search, SlidersHorizontal, SquarePen, Settings } from "@lucide/svelte";
  import { ChevronLeft, ChevronRight, PanelLeft } from "@lucide/svelte";
  import MailList from "#lib/desktop/components/mail/MailList.svelte";
  import MailViewer from "#lib/desktop/components/mail/MailViewer.svelte";
  import { mailFolders, type MailFolderId } from "#lib/desktop/components/mail/folders";
  import { groupEntriesByCategory, type Message, type MessageLabel } from "#lib/desktop/components/mail/types";
  import { Button } from "#lib/desktop/components/ui/button";
  import { uiSettings } from "#lib/desktop/settings/ui.svelte";
  import { categoryDefinitions, type CategoryDefinition } from "#lib/desktop/settings/categorization";

  let { desktopWindow = false, viewDemo }: {
    desktopWindow?: boolean;
    viewDemo?: { categories: CategoryDefinition[]; assignments: string[]; revealed: number };
  } = $props();

  const folders = Object.values(mailFolders);
  const views = ["All categories", "Primary", "Updates", "Promotions", "Newsletters"];
  const labels: MessageLabel[] = ["Projects", "Personal", "Finance", "Design", "Updates"];
  type DemoMessage = Message & { location: Exclude<MailFolderId, "all" | "starred">; snoozedUntil?: string };

  const now = Date.now();
  const originalMessages: Message[] = [
    { id: "sarah", sender: "Leah Cox", senderEmail: "leah.cox@example.com", to: ["you@example.com"], subject: "Weekend plans", preview: "Are you free for lunch on Saturday?", body: "Hey,\n\nAre you free for lunch on Saturday? I was thinking we could try that place on Main Street.\n\nLet me know!\n\nLeah", receivedAt: new Date(now - 15 * 60_000), unread: true },
    { id: "david", sender: "Silas Alvarez", senderEmail: "silas.alvarez@example.com", to: ["you@example.com"], subject: "Monday's meeting", preview: "I've attached the notes from last week.", body: "Hi,\n\nI've attached the notes from last week. Let me know if there's anything else we should cover on Monday.\n\nSilas", receivedAt: new Date(now - 45 * 60_000), unread: true },
    { id: "emily", sender: "Gianna Jackson", senderEmail: "gianna.jackson@example.com", to: ["you@example.com"], subject: "Photos from dinner", preview: "Here are the photos I took on Friday.", body: "Here are the photos I took on Friday. It was great seeing everyone!\n\nGianna", receivedAt: new Date(now - 90 * 60_000), unread: false },
    { id: "michael", sender: "Easton Howard", senderEmail: "easton.howard@example.com", to: ["you@example.com"], subject: "Thank you", preview: "Thanks for your help with this.", body: "Thanks for your help with this. I really appreciate it.\n\nEaston", receivedAt: new Date(now - 120 * 60_000), unread: false },
  ];
  const extraMessages: Message[] = [
    ["Maya Chen", "Launch checklist", "Could you review the release notes before Thursday?"],
    ["Nico Patel", "November invoice", "Here’s the invoice for the design work we wrapped up last week."],
    ["Avery Wilson", "Coffee next week?", "I’ll be downtown on Tuesday. Want to grab coffee around ten?"],
    ["Jules Kim", "Feedback on the mockups", "The second layout gives the inbox more room. Let’s go with that one."],
    ["Morgan Ellis", "Your studio booking", "The studio is reserved from 2 to 4 p.m. on Friday."],
    ["Riley Brooks", "Notes from the call", "I wrote down the open questions for our next meeting."],
    ["Sam Rivera", "Reading list for December", "I pulled together the articles we talked about over lunch."],
    ["Alex Monroe", "Shipping update", "The sample prints are on their way and should arrive tomorrow."],
    ["Jordan Park", "Updated project timeline", "We can start the next round of reviews once the copy is ready."],
    ["Taylor Reed", "Friday dinner", "I booked a table for four at seven."],
    ["Dana Ortiz", "Receipt for your order", "Here’s a copy of the receipt for your records."],
    ["Sasha Green", "December planning", "Could you bring your notes on next month’s priorities?"],
    ["Robin Bell", "New files in the shared folder", "I uploaded the final images and the editable source files."],
    ["Cameron Hall", "Confirming our appointment", "See you Wednesday at 11."],
    ["Jamie Ford", "Notes from the workshop", "Here’s the recap and the topics we didn’t get to."],
    ["Drew Lane", "A quick introduction", "I’d like to introduce you to a colleague working on a similar project."],
  ].map(([sender, subject, body], index) => ({
    id: "sample-" + index,
    sender,
    senderEmail: sender.toLowerCase().replaceAll(" ", ".") + "@example.com",
    to: ["you@example.com"],
    subject,
    preview: body,
    body,
    receivedAt: new Date(now - (135 + index * 15) * 60_000),
    unread: index % 4 === 0,
  }));
  const filedMail = [
    ["archive", "Ari Singh", "Final brand assets", "Here are the final brand files we approved."],
    ["archive", "Blair Lewis", "October meeting notes", "I’ve filed the decisions from our October meeting."],
    ["sent", "Parker Hale", "Re: Workshop dates", "Thursday works for me. Thanks for organizing."],
    ["sent", "Eli Scott", "Updated project brief", "Here’s the revised brief with the scope we discussed."],
    ["drafts", "Quinn Gray", "January planning", "Hi Quinn, could we set aside some time to plan January?"],
    ["drafts", "Finley Moss", "Re: Copy review", "Thanks for the notes. I’ve made a first pass at the edits."],
    ["spam", "Prize Center", "Claim your surprise reward", "You’ve been selected for a promotional reward."],
    ["trash", "Old Events List", "Last month’s event reminder", "A reminder that last month’s meetup starts at six."],
  ] as const;
  const assignedLabels: MessageLabel[] = ["Personal", "Projects", "Personal", "Projects", "Projects", "Finance", "Personal", "Design", "Updates", "Projects", "Personal", "Updates", "Projects", "Personal", "Finance"];
  function makeSampleMailbox(): DemoMessage[] {
    const inbox: DemoMessage[] = [...originalMessages, ...extraMessages].map((message, index) => ({
      ...message,
      location: "inbox",
      label: assignedLabels[index],
      starred: index === 1 || index === 4 || index === 11,
      category: [8, 11, 14].includes(index) ? "updates" : index === 10 ? "newsletters" : "primary",
    }));
    const promotions: DemoMessage = {
      ...inbox[8], id: "promo", sender: "Field Notes", senderEmail: "shop@example.com",
      subject: "A weekend offer on notebooks", preview: "Save 15% on pocket notebooks through Sunday.",
      body: "Save 15% on pocket notebooks through Sunday.", location: "inbox", category: "promotions", unread: false,
    };
    const filed: DemoMessage[] = filedMail.map(([location, sender, subject, body], index) => ({
      id: "filed-" + index,
      location,
      unread: false,
      sender: location === "sent" || location === "drafts" ? "You" : sender,
      senderEmail: location === "sent" || location === "drafts" ? "you@example.com" : sender.toLowerCase().replaceAll(" ", ".") + "@example.com",
      to: location === "sent" || location === "drafts" ? [sender.toLowerCase().replaceAll(" ", ".") + "@example.com"] : ["you@example.com"],
      subject,
      body,
      preview: body,
      receivedAt: new Date(now - (index + 1) * 86_400_000),
    }));
    return [...inbox, promotions, ...filed];
  }
  let mailbox = $state(makeSampleMailbox());
  let folder = $state<MailFolderId>("inbox");
  let category = $state("All categories");
  let label = $state("");
  let query = $state("");
  let filter = $state("All messages");
  let showCategories = $state(false);
  let toolbar = $state<"search" | "filters" | "views" | "settings" | null>(null);
  let density = $state<"balanced" | "compact" | "comfortable">("balanced");
  let layout = $state<"split" | "full">("split");
  let checked = $state<string[]>([]);
  let collapsed = $state<string[]>([]);
  let notice = $state("");
  let draft = $state<{ to: string; subject: string; body: string } | null>(null);
  const messages = $derived(desktopWindow ? mailbox.filter((message) => {
    const belongs = folder === "all" ? !["spam", "trash"].includes(message.location)
      : folder === "starred" ? message.starred && !["spam", "trash"].includes(message.location)
        : message.location === folder;
    return belongs && (!message.snoozedUntil || Date.parse(message.snoozedUntil) <= Date.now())
      && (category === "All categories" || message.category === category.toLowerCase())
      && (!label || message.label === label || message.labelIds?.includes(label))
      && (filter !== "Unread" || message.unread)
      && (filter !== "Starred" || message.starred)
      && (!query.trim() || [message.sender, message.subject, message.body].some((value) => value?.toLowerCase().includes(query.trim().toLowerCase())));
  }) : originalMessages);
  const categories = $derived(viewDemo?.categories ?? categoryDefinitions);
  const entries = $derived(messages.map((message, index) => ({
    message: viewDemo ? {
      ...message,
      label: undefined,
      labelIds: undefined,
      category: index < viewDemo.revealed ? viewDemo.assignments[index] : undefined,
    } : message,
    index,
  })));
  const groups = $derived(showCategories ? groupEntriesByCategory(entries) : [{ name: "Messages", entries }]);
  const unreadCount = $derived(mailbox.filter((message) => message.location === "inbox" && message.unread).length);
  let selectedId = $state("sarah");
  const selected = $derived(messages.findIndex((message) => message.id === selectedId));
  let fullMessageOpen = $state(false);
  const split = $derived(desktopWindow ? layout === "split" : uiSettings.mailListView === "split");
  const active = $derived(entries[selected]?.message);

  function select(index: number) {
    if (!messages[index]) return;
    selectedId = messages[index].id;
    if (!split) fullMessageOpen = true;
  }

  function navigate(next: MailFolderId, nextLabel = "") {
    folder = next;
    label = nextLabel;
    category = "All categories";
    filter = "All messages";
    query = "";
    checked = [];
    collapsed = [];
    fullMessageOpen = false;
    notice = "";
    draft = null;
    toolbar = null;
  }

  function updateMessage(patch: Partial<DemoMessage>) {
    if (!active) return;
    mailbox = mailbox.map((message) => message.id === active.id ? { ...message, ...patch } : message);
    if (patch.location || patch.snoozedUntil) fullMessageOpen = false;
  }

  function saveDraft(location: "sent" | "drafts") {
    if (!draft) return;
    const { to, subject, body } = draft;
    mailbox = [{ id: crypto.randomUUID(), sender: "You", to: [to], subject, body, preview: body,
      receivedAt: new Date(), unread: false, location }, ...mailbox];
    navigate(location);
    notice = location === "sent" ? "Added to sample Sent. No email was sent." : "Saved to sample Drafts.";
  }

  function toggleToolbar(panel: typeof toolbar) {
    if (panel === "search" && toolbar !== "search") navigate("all");
    toolbar = toolbar === panel ? null : panel;
    fullMessageOpen = false;
  }

  function compose(kind?: "reply" | "forward") {
    notice = "";
    draft = {
      to: kind === "reply" ? active?.senderEmail ?? "" : "",
      subject: kind && active ? (kind === "reply" ? "Re: " : "Fwd: ") + active.subject : "",
      body: kind === "forward" ? active?.body ?? "" : "",
    };
  }

</script>

{#snippet header()}
  <header class="flex h-10 shrink-0 items-center gap-1 px-3 pt-2">
    <div class="flex min-w-0 flex-1 items-center gap-2">
      {#if !split && fullMessageOpen}
        <Button variant="ghost" size="sm" onclick={() => fullMessageOpen = false}><ArrowLeft /> {mailFolders[folder].label}</Button>
      {:else}
        <Inbox size={16} class="shrink-0 text-muted-foreground" aria-hidden="true" />
        <span class="hidden truncate text-sm font-medium md:block">{label || mailFolders[folder].label}</span>
        <select aria-label="Mailbox folder" class="min-w-0 rounded border bg-background text-xs md:hidden" value={folder} onchange={(event) => navigate(event.currentTarget.value as MailFolderId)}>
          {#each folders as item (item.id)}<option value={item.id}>{item.label}</option>{/each}
        </select>
      {/if}
    </div>
    <div class="flex items-center text-muted-foreground">
      <Button variant="ghost" size="icon-xs" aria-label="Search sample mail" aria-expanded={toolbar === "search"} onclick={() => toggleToolbar("search")}><Search /></Button>
      <Button variant="ghost" size="icon-xs" aria-label="Reset sample mailbox" title="Reset sample mailbox" onclick={() => { mailbox = makeSampleMailbox(); selectedId = "sarah"; navigate("inbox"); notice = "Sample mailbox reset."; }}><RefreshCw /></Button>
      <Button variant="ghost" size="icon-xs" aria-label="Filters" aria-expanded={toolbar === "filters"} onclick={() => toggleToolbar("filters")}><ListFilter /></Button>
      <Button variant="ghost" size="icon-xs" aria-label="Views" aria-expanded={toolbar === "views"} onclick={() => toggleToolbar("views")}><Layers /></Button>
      <Button variant="ghost" size="icon-xs" aria-label="Layout settings" aria-expanded={toolbar === "settings"} onclick={() => toggleToolbar("settings")}><SlidersHorizontal /></Button>
    </div>
  </header>
  {#if toolbar}
    <div class="grid gap-2 border-b border-border px-3 py-2 text-xs">
      {#if toolbar === "search"}
        <input type="search" aria-label="Search sample mail" placeholder="Search sample mail" bind:value={query} class="min-w-0 rounded-md border bg-background px-2 py-1.5" />
      {:else if toolbar === "filters"}
        <label class="flex flex-wrap items-center justify-between gap-2">Show
          <select bind:value={filter} class="rounded-md border bg-background px-2 py-1">
            <option>All messages</option><option>Unread</option><option>Starred</option>
          </select>
        </label>
      {:else if toolbar === "views"}
        <label class="flex flex-wrap items-center justify-between gap-2">Sample AI view
          <select bind:value={category} class="rounded-md border bg-background px-2 py-1">
            {#each views as view (view)}<option>{view}</option>{/each}
          </select>
        </label>
        <label class="flex items-center gap-2"><input type="checkbox" bind:checked={showCategories} /> Group by category</label>
      {:else}
        <label class="flex flex-wrap items-center justify-between gap-2">Density
          <select bind:value={density} class="rounded-md border bg-background px-2 py-1">
            <option value="comfortable">Relaxed</option><option value="balanced">Balanced</option><option value="compact">Compact</option>
          </select>
        </label>
        <label class="flex flex-wrap items-center justify-between gap-2">Reading pane
          <select bind:value={layout} class="rounded-md border bg-background px-2 py-1">
            <option value="split">Split</option><option value="full">Full width</option>
          </select>
        </label>
      {/if}
    </div>
  {/if}
  {#if notice}<p class="px-3 py-1 text-xs text-muted-foreground" role="status">{notice}</p>{/if}
{/snippet}
{#snippet list()}
  <MailList
    {categories}
    singleLabel={desktopWindow}
    density={desktopWindow ? density : undefined}
    visibleEntries={entries} visibleGroups={groups} showCategorySubgroups={false} categoryGroups={[]}
    isGroupOpen={(key) => !collapsed.includes(key)}
    ongroupopenchange={(key, open) => collapsed = open ? collapsed.filter((item) => item !== key) : [...collapsed, key]}
    visibleFields={["sender", "subject", "time", "attachments"]}
    focusedMessageId={split ? active?.id : null} isChecked={(id) => checked.includes(id)} emptyStatus="" mailboxState="ready"
    emptyFolder={mailFolders[folder]} hasFilters={!!(query || label || filter !== "All messages" || category !== "All categories")}
    onclearfilters={() => navigate(folder)} onretry={() => {}} onloadmore={() => {}}
    onselect={select}
    oncheckedchange={(id, value) => checked = value ? [...new Set([...checked, id])] : checked.filter((item) => item !== id)}
    ongroupcheckedchange={(ids, value) => checked = value ? [...new Set([...checked, ...ids])] : checked.filter((id) => !ids.includes(id))}
  />
{/snippet}
{#snippet reader()}
  <div class="h-full min-w-0" inert={!desktopWindow}>
    <MailViewer message={active} {folder} {categories} showEmpty canModify canSend singleLabel={desktopWindow}
      canGoPrevious={selected > 0} canGoNext={selected >= 0 && selected < messages.length - 1}
      labels={labels.map((name) => ({ id: name, name }))}
      onprevious={() => select(selected - 1)} onnext={() => select(selected + 1)}
      onarchive={() => updateMessage({ location: "archive" })} ontrash={() => updateMessage({ location: "trash" })}
      onstar={() => updateMessage({ starred: !active?.starred })} onmarkread={() => updateMessage({ unread: false })}
      onsnooze={(until) => updateMessage({ snoozedUntil: until })}
      oncategorychange={(value) => updateMessage({ category: value })}
      ontogglelabel={(id, enabled) => updateMessage({ label: active?.label === id && !enabled ? undefined : active?.label, labelIds: enabled ? [...new Set([...(active?.labelIds ?? []), id])] : active?.labelIds?.filter((item) => item !== id) })}
      onreply={() => compose("reply")} onforward={() => compose("forward")}
    />
  </div>
{/snippet}

<div class="{desktopWindow ? 'relative flex min-h-[22rem] w-full overflow-hidden bg-background/65 text-foreground backdrop-blur-lg sm:aspect-[16/10]' : 'flex aspect-[16/10] w-full overflow-hidden rounded-xl border border-border/70 bg-background text-foreground shadow-xs'} font-[system-ui,sans-serif] [&_:is(h1,h2,h3,h4,h5,h6)]:font-[system-ui,sans-serif]" aria-label="Sample inbox preview">
  {#if desktopWindow && !viewDemo}
    <div class="absolute left-3 top-2 z-20 hidden items-center gap-5 md:flex">
        <div class="flex items-center gap-2" aria-hidden="true">
          <span class="size-3 rounded-full bg-[#ff5f57] ring-1 ring-inset ring-black/10"></span>
          <span class="size-3 rounded-full bg-[#febc2e] ring-1 ring-inset ring-black/10"></span>
          <span class="size-3 rounded-full bg-[#28c840] ring-1 ring-inset ring-black/10"></span>
        </div>
        <div class="flex items-center text-muted-foreground">
          <span aria-hidden="true" class="grid size-8 shrink-0 place-items-center"><PanelLeft class="cn-rtl-flip size-4" /></span>
          <Button variant="ghost" size="icon-xs" aria-label="Previous message" disabled={selected <= 0} onclick={() => select(selected - 1)}><ChevronLeft /></Button>
          <Button variant="ghost" size="icon-xs" aria-label="Next message" disabled={messages.length === 0 || selected === messages.length - 1} onclick={() => select(selected + 1)}><ChevronRight /></Button>
        </div>
      </div>
    <aside class="hidden w-[220px] shrink-0 overflow-hidden md:block" aria-label="Preview sidebar">
      <div class="no-scrollbar h-full w-[220px] overflow-y-auto px-2 pb-2 pt-12">
      <Button variant="ghost" class="w-full justify-start gap-3 px-2 text-muted-foreground" onclick={() => compose()}><SquarePen /> Compose</Button>
      <Button variant="ghost" class="w-full justify-start gap-3 px-2 text-muted-foreground" onclick={() => toggleToolbar("search")}><Search /> Search</Button>
      <p class="mt-5 flex h-8 items-center px-2 text-xs font-medium text-muted-foreground">Mailbox</p>
      {#each folders as item (item.id)}
        <Button variant="ghost" class="w-full justify-start gap-3 px-2 text-muted-foreground aria-pressed:bg-black/12 dark:aria-pressed:bg-white/16" aria-pressed={item.id === folder && !label} onclick={() => navigate(item.id)}>
          <item.icon />{item.label}
          {#if item.id === "inbox"}<span class="ml-auto text-xs">{unreadCount}</span>{/if}
        </Button>
      {/each}
      <p class="mt-4 flex h-8 items-center px-2 text-xs font-medium text-muted-foreground">Labels</p>
      {#each labels as name (name)}
        <Button variant="ghost" size="sm" class="w-full justify-start px-2 text-muted-foreground aria-pressed:bg-black/12 dark:aria-pressed:bg-white/16" aria-pressed={label === name} onclick={() => navigate("all", name)}>{name}</Button>
      {/each}
      <Button variant="ghost" class="mt-4 w-full justify-start gap-3 px-2 text-muted-foreground" onclick={() => toggleToolbar("settings")}><Settings /> Settings</Button>
      </div>
    </aside>
  {/if}
  <div class="flex min-w-0 flex-1 {desktopWindow ? 'overflow-hidden bg-background' : ''} {desktopWindow && !viewDemo ? 'md:rounded-l-xl md:border-l md:border-border/70' : ''}">
  {#if draft}
    <form class="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-4 text-sm" onsubmit={(event) => { event.preventDefault(); saveDraft("sent"); }}>
      <div class="flex items-center justify-between gap-2">
        <p class="font-medium">Compose sample email</p>
        <Button variant="ghost" size="sm" onclick={() => draft = null}>Close</Button>
      </div>
      <label class="grid gap-1">To <input type="email" required bind:value={draft.to} class="rounded-md border bg-background px-2 py-1" /></label>
      <label class="grid gap-1">Subject <input bind:value={draft.subject} class="rounded-md border bg-background px-2 py-1" /></label>
      <label class="grid gap-1">Message <textarea rows="4" bind:value={draft.body} class="rounded-md border bg-background px-2 py-1"></textarea></label>
      <div class="flex flex-wrap gap-2">
        <Button type="submit">Send sample</Button>
        <Button variant="outline" onclick={() => saveDraft("drafts")}>Save draft</Button>
      </div>
    </form>
  {:else if split}
    <div class="flex min-w-0 basis-[46%] flex-col border-r border-border">
      {@render header()}
      <div class="min-h-0 flex-1">{@render list()}</div>
    </div>
    <div class="min-w-0 flex-1">{@render reader()}</div>
  {:else}
    <div class="flex min-w-0 flex-1 flex-col">
      {@render header()}
      <div class="min-h-0 flex-1">{#if fullMessageOpen}{@render reader()}{:else}{@render list()}{/if}</div>
    </div>
  {/if}
  </div>
</div>
