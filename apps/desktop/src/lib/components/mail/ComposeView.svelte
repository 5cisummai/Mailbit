<script module lang="ts">
  type DraftFields = { to: string; subject: string; body: string };
  type DraftSession = { id?: string; fields?: DraftFields; pending?: Promise<void>; error?: string; dirty?: boolean; editable?: boolean };
  const sessions = new Map<string, DraftSession>();
  const activeDraftSaves = new Set<() => void>();

  export async function flushDraftSaves() {
    const prefix = JSON.stringify([getSessionToken()]).slice(0, -1) + ",";
    for (const save of activeDraftSaves) save();

    const currentSessions = [...sessions].filter(([key]) => key.startsWith(prefix));
    await Promise.all(currentSessions.map(([, session]) => session.pending));
    const unsaved = currentSessions.find(([, session]) => session.dirty)?.[1];
    if (unsaved) {
      throw new Error(unsaved.error ?? "Reopen the unsaved draft before restarting Mailbit.");
    }
  }

  function sessionKey(mailboxId: string, slot: string) {
    return JSON.stringify([getSessionToken(), mailboxId, slot]);
  }
</script>

<script lang="ts">
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { onMount, tick } from "svelte";
  import { Send, X } from "@lucide/svelte";
  import { getSessionToken, request } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import * as Select from "$lib/components/ui/select";
  import { Textarea } from "$lib/components/ui/textarea";
  import { extractEmail, parseRecipients, validateCompose } from "./compose";
  import { queueSend } from "./undo-send";
  import { playSendSound } from "./send-feedback";
  import { desktopUpdates } from "$lib/desktop-updates.svelte";

  let {
    mailboxId,
    canSend = false,
    fromLabel = "",
    fromOptions = [],
    onfromchange,
    initialTo = "",
    initialSubject = "",
    initialBody = "",
    draftId,
    slot = "compose",
    canSave = false,
    ondiscard,
    onqueued,
    onrestore,
  }: {
    mailboxId: string;
    canSend?: boolean;
    fromLabel?: string;
    fromOptions?: { id: string; email: string }[];
    onfromchange?: (id: string, fields: DraftFields) => void;
    initialTo?: string;
    initialSubject?: string;
    initialBody?: string;
    draftId?: string;
    slot?: string;
    canSave?: boolean;
    ondiscard?: () => void;
    onqueued?: () => void;
    onrestore?: () => void;
  } = $props();

  // The parent remounts this component (via `{#key}`) for each new draft, so initial values are read once.
  // svelte-ignore state_referenced_locally
  let to = $state(initialTo);
  // svelte-ignore state_referenced_locally
  let subject = $state(initialSubject);
  // svelte-ignore state_referenced_locally
  let body = $state(initialBody);
  let error = $state("");
  let errorField = $state<"to" | "subject" | "body" | null>(null);
  let subjectInput: HTMLInputElement | null = $state(null);
  let toInput: HTMLInputElement | null = $state(null);
  let bodyInput: HTMLTextAreaElement | null = $state(null);
  let composePage: HTMLDivElement | null = $state(null);
  let ready = $state(false);
  let editable = $state(true);
  let session: DraftSession = $state.raw({ });
  let original: DraftFields;
  let key: string;
  let finished = false;
  const draftPath = (id?: string) => `/v1/mailboxes/${encodeURIComponent(mailboxId)}/drafts${id === undefined ? "" : "/" + encodeURIComponent(id)}`;
  const canSubmit = $derived(ready && editable && (!draftId || canSave) && canSend && Boolean(mailboxId));
  const fieldsDisabled = $derived(!ready || !editable);
  const disabledReason = $derived(
    canSend ? "" : "Connect a mailbox with send access in Account settings.",
  );
  // Keep the stored and sent message in plain-text quote format while presenting
  // the original message as a separate, editable quotation.
  const replyQuote = $derived.by(() => {
    const match = body.match(/^([\s\S]*?)([^\n]* wrote:)\n((?:>[^\n]*(?:\n|$))+)$/);
    if (!match) return null;
    return { reply: match[1], intro: match[2], text: match[3].replace(/\n$/, "").split("\n").map((line) => line.replace(/^> ?/, "")).join("\n") };
  });

  function updateReplyQuote(reply: string, intro: string, text: string) {
    const separator = reply.endsWith("\n") ? "" : "\n";
    body = `${reply}${separator}${intro}\n${text.split("\n").map((line) => line ? `> ${line}` : ">").join("\n")}`;
  }

  onMount(() => {
    let mounted = true;
    key = sessionKey(mailboxId, slot);
    if (draftId) {
      const prefix = JSON.stringify([getSessionToken(), mailboxId]).slice(0, -1) + ",";
      for (const [candidateKey, candidate] of sessions) {
        if (candidate.id === draftId && candidateKey.startsWith(prefix)) {
          key = candidateKey;
          break;
        }
      }
    }
    session = sessions.get(key) ?? { id: draftId };
    sessions.set(key, session);
    void restore();
    async function restore() {
      try {
        await session.pending;
        if (!mounted) return;
        sessions.set(key, session);
        if (session.id && !session.dirty) {
          const draft = await request<DraftFields & { editable: boolean }>(draftPath(session.id));
          if (!mounted) return;
          session.editable = draft.editable;
          session.fields = { to: draft.to, subject: draft.subject, body: draft.body };
        }
        editable = session.editable ?? true;
        if (!editable) error = "Open this draft in your mail provider to edit its original content.";
        if (session.fields) ({ to, subject, body } = session.fields);
        original = { to, subject, body };
        if (session.error) error = session.error;
        ready = true;
        await tick();
        if (mounted && editable) {
          if (!to.trim()) toInput?.focus();
          else {
            bodyInput?.focus();
            bodyInput?.setSelectionRange(0, 0);
            if (bodyInput) bodyInput.scrollTop = 0;
          }
        }
      } catch (cause) {
        error = cause instanceof Error ? cause.message : "Could not load draft.";
      }
    }
    activeDraftSaves.add(saveDraft);
    return () => {
      mounted = false;
      activeDraftSaves.delete(saveDraft);
      saveDraft();
    };
  });

  function saveDraft() {
    if (!ready || !editable || finished) return;
    const fields = { to, subject, body };
    const changed = JSON.stringify(fields) !== JSON.stringify(original);
    if (!changed && !session.dirty) return;
    if (!session.id && !Object.values(fields).some((value) => value.trim())) {
      if (isTauri()) void invoke("record_mail_feature", { feature: "send" }).catch(() => {});
      sessions.delete(key);
      return;
    }
    if (session.pending && session.dirty && JSON.stringify(fields) === JSON.stringify(session.fields)) return;

    session.fields = fields;
    session.dirty = true;
    const recipients = parseRecipients(to).map(extractEmail);
    if (!canSave || recipients.some((address) => !address)) {
      session.error = canSave ? "Fix the recipient addresses to save this draft." : "Reconnect to grant permission to save drafts.";
      return;
    }
    const previousSave = session.pending;
    const save = (async () => {
      await previousSave;
      try {
        const { id } = await request<{ id: string }>(draftPath(session.id), {
          method: session.id ? "PUT" : "POST",
          body: JSON.stringify({ ...fields, to: recipients }),
        });
        session.id = id;
        original = fields;
        if (session.fields === fields) {
          session.dirty = false;
          session.error = undefined;
        }
        window.dispatchEvent(new CustomEvent("mailbit-drafts-changed", { detail: mailboxId }));
      } catch (cause) {
        if (session.fields === fields) {
          session.error = `Draft could not be saved. ${cause instanceof Error ? cause.message : ""}`;
        }
      }
    })().finally(() => {
      if (session.pending === save) session.pending = undefined;
    });
    session.pending = save;
  }

  async function send() {
    if (!canSubmit || finished || desktopUpdates.restarting) return;
    const result = validateCompose({ to, subject, body });
    if (!result.ok) {
      error = result.message;
      errorField = result.message.startsWith("Subject") ? "subject" : result.message.startsWith("Message") ? "body" : "to";
      await tick();
      const invalidField = errorField === "subject" ? subjectInput : errorField === "body" ? bodyInput : toInput;
      invalidField?.focus();
      return;
    }
    error = "";
    errorField = null;
    const fields = { to, subject, body };
    const token = getSessionToken();
    const sendingMailbox = mailboxId;
    const path = session.id ? draftPath(session.id) + "/send" : `/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/send`;
    const restore = onrestore;
    playSendSound();
    finished = true;
    ready = false;
    session.fields = fields;
    session.dirty = true;
    session.error = undefined;
    let release!: () => void;
    session.pending = new Promise<void>((resolve) => { release = resolve; });
    const page = composePage;
    if (page && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const flight = page.animate([
        { transform: "translateY(0)", opacity: 1 },
        { transform: "translateY(-100%)", opacity: 0 },
      ], { duration: 320, easing: "cubic-bezier(0.5, 0, 0.85, 0.55)", fill: "forwards" });
      await flight.finished.catch(() => {});
    }
    queueSend(async () => {
      try {
        if (token !== getSessionToken()) throw new Error("Send canceled because mailbox access changed.");
        await request(path, { method: "POST", body: JSON.stringify({ ...fields, to: result.recipients }) });
        sessions.delete(key);
        session.id = undefined;
        session.fields = undefined;
        session.dirty = false;
        window.dispatchEvent(new CustomEvent("mailbit-drafts-changed", { detail: sendingMailbox }));
        window.dispatchEvent(new CustomEvent("mailbit-message-sent", { detail: sendingMailbox }));
      } catch (cause) {
        session.error = cause instanceof Error ? cause.message : "Could not send message.";
        throw cause;
      } finally {
        release();
      }
    }, () => {
      release();
      if (token === getSessionToken()) restore?.();
    });
    if (page?.isConnected) onqueued?.();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.metaKey === event.ctrlKey || event.defaultPrevented ||
      event.isComposing || event.repeat || event.altKey || event.shiftKey) return;
    if (event.composedPath().some((node) => node instanceof Element &&
      node.matches('[role="listbox"], [role="combobox"], [role="menu"]'))) return;
    event.preventDefault();
    void send();
  }

  const fieldClass = "border-0 bg-transparent shadow-none focus-visible:ring-2 dark:bg-transparent";
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={composePage} inert={desktopUpdates.restarting} class="flex h-full min-h-0 flex-col bg-background" onkeydown={handleKeydown}>
  <div class="flex h-10 shrink-0 items-center justify-between gap-2 bg-background px-3">
    <Button variant="ghost" size="icon-sm" aria-label="Close compose" title="Close compose" onclick={() => ondiscard?.()}><X /></Button>
    <Button size="sm" disabled={!canSubmit} aria-keyshortcuts="Meta+Enter Control+Enter" title={disabledReason || "Send (⌘/Ctrl+Enter)"} onclick={send}><Send /> Send</Button>
  </div>

  <div class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto flex min-h-full w-full max-w-4xl flex-col p-3 sm:p-5">
      <header class="grid gap-4 px-6 pt-6">
        <div>
          <label class="sr-only" for="compose-subject">Subject</label>
          <Input
            id="compose-subject"
            bind:ref={subjectInput}
            bind:value={subject}
            class={`${fieldClass} h-auto px-0 py-1 text-2xl font-semibold tracking-tight md:text-2xl`}
            type="text"
            autocomplete="off"
            placeholder="Subject"
            aria-invalid={errorField === "subject"}
            aria-describedby={errorField === "subject" ? "compose-error" : undefined}
            disabled={fieldsDisabled}
          />
        </div>
        <div class="grid gap-2 text-sm">
          {#if fromLabel || fromOptions.length}
            <div class="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
              <span class="text-muted-foreground">From:</span>
              {#if onfromchange && fromOptions.some((option) => option.id !== mailboxId) && ready && !session.id}
                <Select.Root type="single" value={mailboxId} onValueChange={(id) => {
                  if (id === mailboxId || !fromOptions.some((option) => option.id === id)) return;
                  finished = true;
                  sessions.delete(key);
                  onfromchange?.(id, { to, subject, body });
                }}>
                  <Select.Trigger size="sm" aria-label="From address" class="w-fit max-w-full">
                    <span class="truncate">{fromLabel || "Choose an address"}</span>
                  </Select.Trigger>
                  <Select.Content>
                    {#each fromOptions as option (option.id)}
                      <Select.Item value={option.id} label={option.email}>{option.email}</Select.Item>
                    {/each}
                  </Select.Content>
                </Select.Root>
              {:else}
                <span class="min-w-0 break-all">{fromLabel}</span>
              {/if}
            </div>
          {/if}
          <div class="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
            <label class="text-muted-foreground" for="compose-to">To:</label>
            <Input
              id="compose-to"
              bind:ref={toInput}
              bind:value={to}
              class={`${fieldClass} h-8 px-0`}
              type="text"
              autocomplete="off"
              spellcheck={false}
              placeholder="name@example.com, another@example.com"
              aria-invalid={errorField === "to"}
              aria-describedby={errorField === "to" ? "compose-error" : undefined}
              disabled={fieldsDisabled}
            />
          </div>
        </div>
        {#if error || disabledReason}
          <p id="compose-error" class:text-destructive={!!error} class:text-muted-foreground={!error} class="text-sm" role="status">
            {error || disabledReason}
          </p>
        {/if}
      </header>
      <section aria-label="Message body" class="flex flex-1 flex-col px-6 py-7">
        <label class="sr-only" for="compose-body">Message</label>
        {#if replyQuote}
        <Textarea
          id="compose-body"
          bind:ref={bodyInput}
          value={replyQuote.reply}
          oninput={(event) => updateReplyQuote(event.currentTarget.value, replyQuote!.intro, replyQuote!.text)}
          class="min-h-14 resize-none border-0 bg-transparent px-0 py-0 text-sm leading-7 shadow-none focus-visible:ring-2 dark:bg-transparent [field-sizing:content]"
          placeholder="Write your message…"
          aria-invalid={errorField === "body"}
          aria-describedby={errorField === "body" ? "compose-error" : undefined}
          disabled={fieldsDisabled}
        ></Textarea>
        <p class="text-sm leading-7">{replyQuote.intro}</p>
        <div class="mt-2 border-l-2 border-border pl-4">
          <Textarea
            aria-label="Quoted message"
            value={replyQuote.text}
            oninput={(event) => updateReplyQuote(replyQuote!.reply, replyQuote!.intro, event.currentTarget.value)}
            class="min-h-7 w-full resize-none border-0 bg-transparent px-0 py-0 text-sm leading-7 text-muted-foreground shadow-none focus-visible:ring-2 dark:bg-transparent [field-sizing:content]"
            disabled={fieldsDisabled}
          ></Textarea>
        </div>
        {:else}
        <Textarea
          id="compose-body"
          bind:ref={bodyInput}
          bind:value={body}
          class="min-h-[240px] flex-1 resize-none border-0 bg-transparent px-0 py-0 text-sm leading-7 shadow-none focus-visible:ring-2 dark:bg-transparent"
          placeholder="Write your message…"
          aria-invalid={errorField === "body"}
          aria-describedby={errorField === "body" ? "compose-error" : undefined}
          disabled={fieldsDisabled}
        ></Textarea>
        {/if}
      </section>
    </div>
  </div>
</div>
