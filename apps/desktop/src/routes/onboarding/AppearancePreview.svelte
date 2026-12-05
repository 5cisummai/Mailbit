<script lang="ts">
  import { ArrowLeft, Inbox, Layers, ListFilter, RefreshCw, SlidersHorizontal } from "@lucide/svelte";
  import MailList from "$lib/components/mail/MailList.svelte";
  import MailViewer from "$lib/components/mail/MailViewer.svelte";
  import { mailFolders } from "$lib/components/mail/folders";
  import type { Message } from "$lib/components/mail/types";
  import { Button } from "$lib/components/ui/button";
  import { uiSettings } from "$lib/settings/ui.svelte";

  const now = Date.now();
  const messages: Message[] = [
    { id: "sarah", sender: "Leah Cox", senderEmail: "leah.cox@example.com", to: ["you@example.com"], subject: "Weekend plans", preview: "Are you free for lunch on Saturday?", body: "Hey,\n\nAre you free for lunch on Saturday? I was thinking we could try that place on Main Street.\n\nLet me know!\n\nLeah", receivedAt: new Date(now - 15 * 60_000), unread: true },
    { id: "david", sender: "Silas Alvarez", senderEmail: "silas.alvarez@example.com", to: ["you@example.com"], subject: "Monday's meeting", preview: "I've attached the notes from last week.", body: "Hi,\n\nI've attached the notes from last week. Let me know if there's anything else we should cover on Monday.\n\nSilas", receivedAt: new Date(now - 45 * 60_000), unread: true },
    { id: "emily", sender: "Gianna Jackson", senderEmail: "gianna.jackson@example.com", to: ["you@example.com"], subject: "Photos from dinner", preview: "Here are the photos I took on Friday.", body: "Here are the photos I took on Friday. It was great seeing everyone!\n\nGianna", receivedAt: new Date(now - 90 * 60_000), unread: false },
    { id: "michael", sender: "Easton Howard", senderEmail: "easton.howard@example.com", to: ["you@example.com"], subject: "Thank you", preview: "Thanks for your help with this.", body: "Thanks for your help with this. I really appreciate it.\n\nEaston", receivedAt: new Date(now - 120 * 60_000), unread: false },
  ];
  const entries = messages.map((message, index) => ({ message, index }));
  const groups = [{ name: "Today", entries }];
  let selected = $state<number | null>(0);
  let fullMessageOpen = $state(false);
  const split = $derived(uiSettings.mailListView === "split");
  const active = $derived(selected === null ? undefined : messages[selected]);

  function select(index: number) {
    selected = index;
    if (!split) fullMessageOpen = true;
  }
</script>

{#snippet header()}
  <header class="flex h-10 shrink-0 items-center gap-1 px-3 pt-2">
    <div class="flex min-w-0 flex-1 items-center gap-2">
      {#if !split && fullMessageOpen}
        <Button variant="ghost" size="sm" onclick={() => fullMessageOpen = false}><ArrowLeft /> Inbox</Button>
      {:else}
        <Inbox size={16} class="shrink-0 text-muted-foreground" aria-hidden="true" />
        <span class="truncate text-sm font-medium">Inbox</span>
      {/if}
    </div>
    <div class="flex items-center text-muted-foreground" aria-hidden="true">
      {#each [RefreshCw, ListFilter, Layers, SlidersHorizontal] as Icon}
        <span class="grid size-8 place-items-center"><Icon size={16} /></span>
      {/each}
    </div>
  </header>
{/snippet}
{#snippet list()}
  <MailList
    visibleEntries={entries} visibleGroups={groups} showCategorySubgroups={false} categoryGroups={[]}
    isGroupOpen={() => true} ongroupopenchange={() => {}} visibleFields={["sender", "subject", "time", "attachments"]}
    focusedMessageId={split ? active?.id : null} isChecked={() => false} emptyStatus="" mailboxState="ready"
    emptyFolder={mailFolders.inbox} onclearfilters={() => {}} onretry={() => {}} onloadmore={() => {}}
    onselect={select} oncheckedchange={() => {}} ongroupcheckedchange={() => {}}
  />
{/snippet}
{#snippet reader()}
  <div class="h-full min-w-0" inert>
    <MailViewer message={active} folder="inbox" showEmpty canModify canSend canGoPrevious={selected !== null && selected > 0} canGoNext={selected !== null && selected < messages.length - 1} />
  </div>
{/snippet}

<div class="flex h-[450px] w-full overflow-hidden rounded-xl border border-border/70 bg-background text-foreground shadow-xs" aria-label="Sample inbox preview">
  {#if split}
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
