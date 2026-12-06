<script lang="ts">
  import { ArrowUp, History, Navigation, Plus } from "@lucide/svelte";
  import MailEmptyState from "$lib/components/mail/MailEmptyState.svelte";
  import * as Bubble from "$lib/components/ui/bubble";
  import { onDestroy, onMount, tick } from "svelte";
  import {
    request, streamAgentChat, type AgentActivity, type AgentConversation,
    type AgentConversationSummary, type AgentProgressEvent,
  } from "$lib/api";
  import AgentActivityTrace from "./AgentActivityTrace.svelte";
  import AgentMarkdown from "./AgentMarkdown.svelte";
  import { cn } from "$lib/utils";
  import { buttonVariants } from "$lib/components/ui/button";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import * as InputGroup from "$lib/components/ui/input-group";
  import * as Message from "$lib/components/ui/message";
  import * as MessageScroller from "$lib/components/ui/message-scroller";

  type ChatMessage = { id: string; role: "user" | "assistant"; text: string; activity?: AgentActivity[]; notes?: string[]; durationMs?: number };
  let { mailboxId }: { mailboxId?: string } = $props();

  let input = $state<HTMLTextAreaElement | null>(null);

  let focusComposerOnClose = false;

  function insert(text: string) {
    draft = draft.trimEnd() ? `${draft.trimEnd()} ${text}` : text;
    focusComposerOnClose = true;
  }

  async function focusAfterInsert(event: Event) {
    if (!focusComposerOnClose) return;
    focusComposerOnClose = false;
    event.preventDefault();
    await tick();
    input?.focus();
    input?.setSelectionRange(draft.length, draft.length);
  }

  let messages = $state<ChatMessage[]>([]);
  let draft = $state("");
  let sending = $state(false);
  let error = $state("");
  let activity = $state<AgentActivity[]>([]);
  let notes = $state<string[]>([]);
  let streamedText = $state("");
  let controller: AbortController | undefined;
  const lifetime = new AbortController();
  let conversationId = $state<string>();
  let conversations = $state<AgentConversationSummary[]>([]);
  let loading = $state(false);

  onDestroy(() => {
    lifetime.abort();
    controller?.abort();
  });

  async function refreshConversations() {
    const result = await request<{ conversations: AgentConversationSummary[] }>("/v1/agent/conversations", {
      signal: lifetime.signal,
    });
    conversations = result.conversations;
  }

  async function openConversation(id: string) {
    if (sending || loading) return;
    loading = true;
    error = "";
    try {
      const chat = await request<AgentConversation>(`/v1/agent/conversations/${encodeURIComponent(id)}`, {
        signal: lifetime.signal,
      });
      conversationId = chat.id;
      messages = chat.turns.flatMap((turn): ChatMessage[] => [
        { id: turn.id, role: "user", text: turn.prompt },
        {
          id: `${turn.id}:reply`,
          role: "assistant",
          text: turn.reply ?? "This message has no saved reply.",
          activity: turn.activity,
          notes: turn.notes,
          durationMs: turn.durationMs ?? undefined,
        },
      ]);
      draft = "";
      activity = [];
      notes = [];
    } catch (cause) {
      if (!lifetime.signal.aborted) error = cause instanceof Error ? cause.message : "Couldn’t open the conversation.";
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    loading = true;
    void (async () => {
      try {
        await refreshConversations();
      } catch {
        if (!lifetime.signal.aborted) error = "Couldn’t load conversation history.";
        return;
      } finally {
        loading = false;
      }
      if (lifetime.signal.aborted) return;
      const recent = conversations.find((chat) => chat.mailboxId === (mailboxId ?? null));
      if (recent) await openConversation(recent.id);
    })();
  });

  function newConversation() {
    conversationId = undefined;
    messages = [];
    draft = "";
    error = "";
    activity = [];
    notes = [];
  }

  function updateProgress(event: AgentProgressEvent) {
    if (event.type === "conversation") {
      conversationId = event.id;
    } else if (event.type === "activity") {
      const item = event.activity;
      activity = activity.some(({ id }) => id === item.id)
        ? activity.map((previous) => previous.id === item.id ? item : previous)
        : [...activity, item];
    } else if (event.type === "text-delta") {
      streamedText += event.text;
    } else {
      if (event.text) notes = [...notes, event.text];
      streamedText = "";
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending || loading) return;

    const message: ChatMessage = { id: crypto.randomUUID(), role: "user", text };
    error = "";
    messages = [...messages, message];
    draft = "";

    sending = true;
    activity = [];
    notes = [];
    streamedText = "";
    let savedPrompt = false;
    controller = new AbortController();
    try {
      const reply = await streamAgentChat({
        conversationId, mailboxId: conversationId ? undefined : mailboxId, text,
      }, (progress) => {
        if (progress.type === "conversation") savedPrompt = true;
        updateProgress(progress);
      }, AbortSignal.any([controller.signal, AbortSignal.timeout(50_000)]));
      conversationId = reply.conversationId;
      messages = [...messages, {
        id: `${reply.turnId}:reply`, role: "assistant", text: reply.text,
        activity: activity.filter(({ status }) => status !== "running"),
        notes, durationMs: reply.durationMs,
      }];
      activity = [];
      notes = [];
    } catch (cause) {
      if (!savedPrompt) {
        messages = messages.filter(({ id }) => id !== message.id);
        draft ||= text;
      }
      error = cause instanceof Error ? cause.message : "Couldn’t send the message. Try again.";
    } finally {
      activity = activity.map((item) => item.status === "running" ? { ...item, status: "error" } : item);
      streamedText = "";
      controller = undefined;
      sending = false;
      if (!lifetime.signal.aborted) void refreshConversations().catch(() => {});
    }
  }
</script>

<section
  aria-label="Agent chat"
  class="flex min-h-0 flex-1 flex-col"
  class:overflow-y-auto={messages.length === 0}
>
  {#if messages.length === 0}
    <MailEmptyState icon={Navigation} title={loading ? "Loading conversation…" : "What can I help you with?"} class="min-h-32 flex-1" />
  {:else}
    <MessageScroller.Provider autoScroll>
      <MessageScroller.Root class="min-h-0 flex-1">
        <MessageScroller.Viewport>
          <MessageScroller.Content class="mx-auto max-w-2xl gap-5 px-5 pt-12 pb-6">
            {#each messages as message, index (message.id)}
              <MessageScroller.Item
                messageId={message.id}
                class={cn(message.role === "user" && messages[index - 1]?.role === "user" && "-mt-4")}
              >
                <Message.Root align={message.role === "user" ? "end" : "start"}>
                  <Message.Content>
                    <span class="sr-only">{message.role === "user" ? "You" : "Agent"}</span>
                    {#if message.role === "user"}
                      <Bubble.Root align="end">
                        <Bubble.Content class={cn(
                          "rounded-[1.25rem] px-3.5 py-2 whitespace-pre-wrap",
                          messages[index - 1]?.role === "user" && "rounded-tr-[0.375rem]",
                          messages[index + 1]?.role === "user" && "rounded-br-[0.375rem]",
                        )}>
                          {message.text}
                        </Bubble.Content>
                      </Bubble.Root>
                    {:else}
                      {#if message.durationMs !== undefined}
                        <AgentActivityTrace items={message.activity ?? []} notes={message.notes ?? []} durationMs={message.durationMs} />
                      {/if}
                      <AgentMarkdown text={message.text} />
                    {/if}
                  </Message.Content>
                </Message.Root>
              </MessageScroller.Item>
            {/each}
            {#if sending || activity.length}
              <Message.Root>
                <Message.Content>
                  <AgentActivityTrace items={activity} {notes} active={sending} writing={Boolean(streamedText)} />
                  {#if streamedText}
                    <AgentMarkdown text={streamedText} streaming />
                  {/if}
                </Message.Content>
              </Message.Root>
            {/if}
          </MessageScroller.Content>
        </MessageScroller.Viewport>
        <MessageScroller.Button />
      </MessageScroller.Root>
    </MessageScroller.Provider>
  {/if}

  <form onsubmit={submit} class="mx-auto flex w-full max-w-2xl shrink-0 flex-col gap-2 px-5 pb-5">
    {#if error}
      <p role="alert" class="text-sm text-destructive">{error}</p>
    {/if}
    <InputGroup.Root class="rounded-[1.75rem] border-border/80 bg-card shadow-xs focus-within:border-border/80! focus-within:ring-0! focus-within:outline-none!">
      <InputGroup.Textarea
        bind:value={draft}
        bind:ref={input}
        aria-label="Message"
        placeholder="Ask about your mail…"
        rows={2}
        maxlength={6000}
        class="field-sizing-content max-h-48 min-h-16 px-4 pt-3.5 pb-1 text-sm leading-relaxed focus:border-transparent! focus:ring-0! focus:outline-none!"
        onkeydown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
      <InputGroup.Addon align="block-end" class="justify-between gap-2 px-3 pt-1 pb-3">
        <div class="flex min-w-0 items-center gap-1">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger class={buttonVariants({ variant: "secondary", size: "icon-sm", class: "rounded-full" })} aria-label="Add a prompt" title="Add a prompt">
              <Plus />
            </DropdownMenu.Trigger>
            <DropdownMenu.Content side="top" onCloseAutoFocus={focusAfterInsert}>
              <DropdownMenu.Group>
                <DropdownMenu.Item onSelect={() => insert("Find emails about ")}>Find emails</DropdownMenu.Item>
                <DropdownMenu.Item onSelect={() => insert("Help me write a rule for ")}>Draft a mail rule</DropdownMenu.Item>
              </DropdownMenu.Group>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger class={buttonVariants({ variant: "ghost", size: "icon-sm", class: "rounded-full" })} disabled={sending || loading} aria-label="Conversation history" title="Conversation history">
              <History />
            </DropdownMenu.Trigger>
            <DropdownMenu.Content side="top" class="w-64">
              <DropdownMenu.Group>
                <DropdownMenu.Item onSelect={newConversation}>New chat</DropdownMenu.Item>
              </DropdownMenu.Group>
              {#if conversations.length}
                <DropdownMenu.Separator />
                <DropdownMenu.RadioGroup value={conversationId ?? ""} onValueChange={openConversation}>
                  {#each conversations as chat (chat.id)}
                    <DropdownMenu.RadioItem value={chat.id}>
                      <span class="truncate">{chat.title}</span>
                    </DropdownMenu.RadioItem>
                  {/each}
                </DropdownMenu.RadioGroup>
              {/if}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </div>
        <InputGroup.Button type="submit" variant="default" size="icon-sm" class="shrink-0 rounded-full" aria-label="Send message" disabled={!draft.trim() || sending || loading}>
          <ArrowUp />
        </InputGroup.Button>
      </InputGroup.Addon>
    </InputGroup.Root>
  </form>
</section>
