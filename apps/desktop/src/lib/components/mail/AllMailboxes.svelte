<script lang="ts">
  import { onMount } from "svelte";
  import { request } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import { openReaderWindow } from "./reader-window";
  import type { MailFolderId } from "./folders";

  type Account = { id: string; email?: string | null; provider: string };
  type Summary = { id: string; subject: string; sender: string; receivedAt: string; unread: boolean };
  let { accounts, folder, title }: { accounts: Account[]; folder: MailFolderId; title: string } = $props();
  const lifetime = new AbortController();
  let rows = $state<{ account: Account; message: Summary }[]>([]);
  let cursors = $state<Record<string, string | null>>({});
  let loading = $state(false);
  let failed = $state(false);
  let readerError = $state("");

  async function load(reset = false) {
    if (loading) return;
    loading = true;
    failed = false;
    if (reset) { rows = []; cursors = {}; }
    await Promise.all(accounts.filter(({ id }) => cursors[id] !== null).map(async (account) => {
      const params = new URLSearchParams({ folder, limit: "30", view: "1" });
      const cursor = cursors[account.id];
      if (cursor) params.set("cursor", cursor);
      try {
        const page = await request<{ messages: Summary[]; nextCursor: string | null }>(
          `/v1/mailboxes/${encodeURIComponent(account.id)}/messages?${params}`, { signal: lifetime.signal },
        );
        if (lifetime.signal.aborted) return;
        const existing = new Set(rows.filter((row) => row.account.id === account.id).map((row) => row.message.id));
        rows = [...rows, ...page.messages.filter(({ id }) => !existing.has(id)).map((message) => ({ account, message }))]
          .sort((a, b) => Date.parse(b.message.receivedAt) - Date.parse(a.message.receivedAt));
        cursors[account.id] = page.nextCursor === cursor ? null : page.nextCursor;
      } catch {
        if (!lifetime.signal.aborted) failed = true;
      }
    }));
    loading = false;
  }

  async function open(account: Account, message: Summary) {
    readerError = "";
    try { await openReaderWindow(account.id, message.id, folder, 1); }
    catch { readerError = "Could not open the message."; }
  }

  onMount(() => {
    void load();
    return () => lifetime.abort();
  });
</script>

<div class="flex min-h-0 flex-1 flex-col">
  <header class="flex items-center justify-between border-b px-4 py-3">
    <h1 class="font-medium">{title}</h1>
    <Button size="sm" variant="ghost" disabled={loading} onclick={() => load(true)}>Refresh</Button>
  </header>
  <div class="min-h-0 flex-1 overflow-auto p-2">
    {#if readerError}<p role="alert" class="px-2 text-sm text-destructive">{readerError}</p>{/if}
    {#if rows.length}
      <ul>
        {#each rows as { account, message } (JSON.stringify([account.id, message.id]))}
          <li>
            <button type="button" class="flex w-full min-w-0 items-center gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-2" onclick={() => open(account, message)}>
              <span class={["size-1.5 shrink-0 rounded-full", message.unread && "bg-primary"]} aria-hidden="true"></span>
              <span class="min-w-0 flex-1">
                <span class={["block truncate", message.unread && "font-medium"]}>{message.subject || "(No subject)"}</span>
                <span class="block truncate text-xs text-muted-foreground">{message.sender} · {account.email || (account.provider === "google" ? "Gmail" : "Outlook")}</span>
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {:else if !loading && !failed}
      <p class="px-3 py-4 text-sm text-muted-foreground">No messages.</p>
    {/if}
    {#if loading}<p role="status" class="px-3 py-2 text-sm text-muted-foreground">Loading messages…</p>{/if}
    {#if failed}
      <p role="alert" class="px-3 py-2 text-sm text-destructive">Could not load messages from every mailbox.</p>
      <Button size="sm" variant="outline" disabled={loading} onclick={() => load()}>Retry</Button>
    {:else if !loading && accounts.some(({ id }) => cursors[id])}
      <Button size="sm" variant="ghost" onclick={() => load()}>Load more</Button>
    {/if}
  </div>
</div>
