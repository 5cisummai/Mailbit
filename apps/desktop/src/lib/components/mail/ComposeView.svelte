<script module lang="ts">
  type DraftFields = { to: string; cc?: string; bcc?: string; subject: string; body: string; html?: string };
  type StoredFile = { id: string; name: string; size: number; kind: string };
  type DraftSession = { id?: string; fields?: DraftFields; pending?: Promise<void>; error?: string; dirty?: boolean; editable?: boolean; files?: File[]; retained?: StoredFile[]; attachmentsChanged?: boolean };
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
  import RichComposeBody from "./RichComposeBody.svelte";
  import RecipientField from "./RecipientField.svelte";
  import { Link, List, ListOrdered, Paperclip, Pencil, Quote, Send, X } from "@lucide/svelte";
  import { attachmentsPath, fetchAttachment, messageAttachments } from "$lib/mail-attachments";
  import { getSessionToken, request } from "$lib/api";
  import * as Card from "$lib/components/ui/card";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import * as Select from "$lib/components/ui/select";
  import { Textarea } from "$lib/components/ui/textarea";
  import { parseRecipients, validateCompose } from "./compose";
  import type { Correspondent } from "./correspondent-index";
  import { queueSend } from "./undo-send";
  import { playSendSound } from "./send-feedback";
  import { desktopUpdates } from "$lib/desktop-updates.svelte";

  let {
    mailboxId,
    canSend = false,
    fromLabel = "",
    fromOptions = [],
    correspondents = [],
    onfromchange,
    initialTo = "",
    initialCc = "",
    initialBcc = "",
    initialSubject = "",
    initialBody = "",
    initialHtml,
    draftId,
    forwardMessageId,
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
    correspondents?: Correspondent[];
    onfromchange?: (id: string, fields: DraftFields) => void;
    initialTo?: string;
    initialCc?: string;
    initialBcc?: string;
    initialSubject?: string;
    initialBody?: string;
    initialHtml?: string;
    draftId?: string;
    forwardMessageId?: string;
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
  let copies = $state({ cc: initialCc, bcc: initialBcc });
  let supportsCcBcc = $state(false);
  // svelte-ignore state_referenced_locally
  let subject = $state(initialSubject);
  // svelte-ignore state_referenced_locally
  let body = $state(initialBody);
  // svelte-ignore state_referenced_locally
  let html = $state(initialHtml);
  let richText = $state(false);
  let richBody: RichComposeBody | undefined = $state();
  let error = $state("");
  let files = $state.raw<File[]>([]);
  let retained = $state.raw<StoredFile[]>([]);
  let attachmentsChanged = $state(false);
  let fileInput: HTMLInputElement;
  let retryLoad: (() => Promise<void>) | undefined;

  function updateAttachments(nextFiles: File[], nextRetained: StoredFile[]) {
    const total = [...nextFiles, ...nextRetained].reduce((bytes, file) => bytes + file.size, 0);
    if (total > 20 * 1024 * 1024 || nextFiles.length + nextRetained.length > 50) {
      error = "Choose up to 50 attachments totaling 20 MiB.";
      return;
    }
    files = nextFiles;
    retained = nextRetained;
    attachmentsChanged = true;
    session.files = files;
    session.retained = retained;
    session.attachmentsChanged = true;
    error = "";
  }

  const recipientFields = ["to", "cc", "bcc"] as const;
  type RecipientKey = (typeof recipientFields)[number];

  function composeFields(): DraftFields {
    return { to, cc: copies.cc, bcc: copies.bcc, subject, body, html };
  }

  function parseAddressFields() {
    const addresses = { to: [], cc: [], bcc: [] } as Record<RecipientKey, string[]>;
    for (const field of recipientFields) {
      const value = field === "to" ? to : copies[field];
      if (!parseRecipients(value).length) continue;
      const result = validateCompose({ to: value, subject: "", body: "" });
      if (!result.ok) return { ok: false as const, field, message: result.message };
      addresses[field] = result.recipients;
    }
    if (addresses.to.length + addresses.cc.length + addresses.bcc.length > 25) {
      return { ok: false as const, field: "to" as const, message: "You can send to at most 25 recipients." };
    }
    return { ok: true as const, addresses };
  }

  function messageContent(content: DraftFields, addresses: Record<RecipientKey, string[]>) {
    return {
      subject: content.subject, body: content.body, html: content.html, to: addresses.to,
      ...(supportsCcBcc ? { cc: addresses.cc, bcc: addresses.bcc } : {}),
    };
  }

  function messagePayload(content: ReturnType<typeof messageContent>) {
    const message = JSON.stringify(content);
    if (!attachmentsChanged) return message;
    const payload = new FormData();
    payload.set("message", message);
    for (const file of files) payload.append("file", file);
    for (const file of retained) payload.append("retain", file.id);
    return payload;
  }
  let errorField = $state<RecipientKey | "subject" | "body" | null>(null);
  let subjectInput: HTMLInputElement | null = $state(null);
  let toInput: HTMLInputElement | null = $state(null);
  let bodyInput: HTMLTextAreaElement | null = $state(null);
  let composePage: HTMLDivElement | null = $state(null);
  let ready = $state(false);
  let saving = $state(false);
  let editable = $state(true);
  let session: DraftSession = $state.raw({ });
  let original: DraftFields;
  let key: string;
  let finished = false;
  const draftPath = (id?: string) => `/v1/mailboxes/${encodeURIComponent(mailboxId)}/drafts${id === undefined ? "" : "/" + encodeURIComponent(id)}`;
  const canSubmit = $derived(ready && !saving && editable && (!draftId || canSave) && canSend && Boolean(mailboxId));
  const fieldsDisabled = $derived(!ready || !editable || saving);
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

  function insertBodyText(kind: "bullet" | "numbered" | "quote" | "link") {
    if (!bodyInput) return;
    const input = bodyInput;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const selected = input.value.slice(start, end);
    if (kind === "link") {
      const text = selected ? `${selected} (https://)` : "https://";
      input.setRangeText(text, start, end, "end");
      const urlStart = start + (selected ? selected.length + 2 : 0);
      input.setSelectionRange(urlStart, urlStart + "https://".length);
    } else {
      const lineStart = input.value.lastIndexOf("\n", start - 1) + 1;
      const lines = input.value.slice(lineStart, end).split("\n");
      const text = lines.map((line, index) => `${kind === "bullet" ? "• " : kind === "quote" ? "> " : `${index + 1}. `}${line}`).join("\n");
      input.setRangeText(text, lineStart, end, "end");
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  }

  function updateReplyQuote(reply: string, intro: string, text: string) {
    const separator = reply.endsWith("\n") ? "" : "\n";
    body = `${reply}${separator}${intro}\n${text.split("\n").map((line) => line ? `> ${line}` : ">").join("\n")}`;
  }

  onMount(() => {
    let mounted = true;
    const lifetime = new AbortController();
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
          const draft = await request<DraftFields & { editable: boolean; attachments?: StoredFile[] }>(draftPath(session.id) + "?richText=true&ccBcc=true");
          if (!mounted) return;
          session.editable = draft.editable;
          session.retained = draft.attachments?.filter((attachment) => attachment.kind === "file") ?? [];
          session.files = [];
          session.attachmentsChanged = false;
          session.fields = { to: draft.to, cc: draft.cc, bcc: draft.bcc, subject: draft.subject, body: draft.body, html: draft.html };
        }
        editable = session.editable ?? true;
        files = session.files ?? [];
        retained = session.retained ?? [];
        attachmentsChanged = session.attachmentsChanged ?? false;
        if (!editable) error = "Open this draft in your mail provider to edit its original content.";
        if (forwardMessageId && !session.id && !session.attachmentsChanged) {
          const path = attachmentsPath(mailboxId, forwardMessageId);
          const list = (await messageAttachments(path, lifetime.signal)).filter((file) => file.kind === "file");
          if (list.length > 50 || list.reduce((total, file) => total + file.size, 0) > 20 * 1024 * 1024) {
            throw new Error("These files exceed Mailbit’s forwarding limit. Open the original message to save the files you need.");
          }
          const forwarded: File[] = [];
          let forwardedBytes = 0;
          for (const file of list) {
            const response = await fetchAttachment(path, file, lifetime.signal);
            const blob = await response.blob();
            forwardedBytes += blob.size;
            if (forwardedBytes > 20 * 1024 * 1024) throw new Error("These files exceed Mailbit’s forwarding limit.");
            forwarded.push(new File([blob], file.name, { type: file.mediaType }));
          }
          if (!mounted) return;
          if (forwarded.length) updateAttachments(forwarded, []);
        }
        if (session.fields) {
          ({ to, subject, body, html } = session.fields);
          copies = { cc: session.fields.cc ?? "", bcc: session.fields.bcc ?? "" };
        }
        const capabilities = await request<{ richText?: boolean; ccBcc?: boolean }>("/v1/mailboxes/compose-capabilities", {
          signal: lifetime.signal,
        }).catch(() => null);
        if (!mounted) return;
        richText = capabilities?.richText === true;
        supportsCcBcc = capabilities?.ccBcc === true;
        if (!supportsCcBcc && (copies.cc || copies.bcc)) throw new Error("Cc and Bcc drafts require an updated Mailbit API.");
        if (html && !richText) throw new Error("Formatted drafts require an updated Mailbit API.");
        original = composeFields();
        if (session.error) error = session.error;
        ready = true;
        await tick();
        if (mounted && editable) {
          if (!to.trim()) toInput?.focus();
          else if (richBody) richBody.focus("start");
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
    retryLoad = restore;
    activeDraftSaves.add(saveDraft);
    return () => {
      mounted = false;
      lifetime.abort();
      activeDraftSaves.delete(saveDraft);
      saveDraft();
    };
  });

  function saveDraft() {
    if (!ready || !editable || finished || saving) return;
    const fields = composeFields();
    const changed = JSON.stringify(fields) !== JSON.stringify(original);
    if (!changed && !attachmentsChanged && !session.dirty) return;
    if (!session.id && !files.length && ![to, copies.cc, copies.bcc, subject, body].some((value) => value.trim())) {
      if (isTauri()) void invoke("record_mail_feature", { feature: "send" }).catch(() => {});
      sessions.delete(key);
      return;
    }

    session.fields = fields;
    session.dirty = true;
    const recipients = parseAddressFields();
    if (!canSave || !recipients.ok) {
      session.error = !canSave ? "Reconnect to grant permission to save drafts."
        : !recipients.ok ? recipients.message : undefined;
      return;
    }
    const payload = messagePayload(messageContent(fields, recipients.addresses));
    saving = true;
    const save = (async () => {
      try {
        const { id } = await request<{ id: string }>(draftPath(session.id), {
          method: session.id ? "PUT" : "POST",
          body: payload,
        });
        session.id = id;
        original = fields;
        if (session.fields === fields) {
          session.dirty = false;
          session.error = undefined;
          if (payload instanceof FormData) {
            session.files = [];
            session.attachmentsChanged = false;
            files = [];
            attachmentsChanged = false;
            const refreshed = await request<{ attachments?: StoredFile[] }>(draftPath(id));
            session.retained = refreshed.attachments?.filter((attachment) => attachment.kind === "file") ?? [];
            retained = session.retained;
          }
        }
        window.dispatchEvent(new CustomEvent("mailbit-drafts-changed", { detail: mailboxId }));
      } catch (cause) {
        if (session.fields === fields) {
          if (session.dirty) {
            session.error = `Draft could not be saved. ${cause instanceof Error ? cause.message : ""}`;
          } else {
            // The write succeeded but the IDs may have changed. Require a fresh provider read.
            ready = false;
            error = "The draft was saved. Reopen it to reload its attachments.";
          }
        }
      }
    })().finally(() => {
      saving = false;
      if (session.pending === save) session.pending = undefined;
    });
    session.pending = save;
  }

  async function send() {
    if (!canSubmit || finished || desktopUpdates.restarting) return;
    const recipients = parseAddressFields();
    if (!recipients.ok) {
      error = recipients.message;
      errorField = recipients.field;
      await tick();
      composePage?.querySelector<HTMLInputElement>(`#compose-${recipients.field}`)?.focus();
      return;
    }
    const allRecipients = Object.values(recipients.addresses).flat();
    const result = validateCompose({ to: allRecipients.join(", "), subject, body });
    if (!result.ok) {
      error = result.message;
      errorField = result.message.startsWith("Subject") ? "subject" : result.message.startsWith("Message") ? "body" : "to";
      await tick();
      const invalidField = errorField === "subject" ? subjectInput : errorField === "body" ? bodyInput : toInput;
      if (errorField === "body" && richBody) richBody.focus();
      else invalidField?.focus();
      return;
    }
    error = "";
    errorField = null;
    const fields = composeFields();
    const content = messageContent(fields, recipients.addresses);
    const payload = messagePayload(content);
    const token = getSessionToken();
    const sendingMailbox = mailboxId;
    const directSendPath = `/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/send`;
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
        if (payload instanceof FormData && canSave) {
          const saved = await request<{ id: string }>(draftPath(session.id), {
            method: session.id ? "PUT" : "POST", body: payload,
          });
          session.id = saved.id;
          session.files = [];
          session.attachmentsChanged = false;
          // If sending fails, the provider draft is now the source of truth.
          session.dirty = false;
          if (token !== getSessionToken()) throw new Error("Send canceled because mailbox access changed.");
          await request(draftPath(saved.id) + "/send", {
            method: "POST", body: JSON.stringify(content),
          });
        } else {
          await request(session.id ? draftPath(session.id) + "/send" : directSendPath, {
            method: "POST", body: payload,
          });
        }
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
    }, payload instanceof FormData ? "Uploading attachments and sending…" : undefined);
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
<div bind:this={composePage} inert={desktopUpdates.restarting} class="flex h-full min-h-0 flex-col bg-background" onkeydown={handleKeydown} ondragover={(event) => {
  if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
}} ondrop={(event) => {
  if (!event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  if (!fieldsDisabled) updateAttachments([...files, ...Array.from(event.dataTransfer.files)], retained);
}}>
  <input type="file" multiple class="hidden" bind:this={fileInput} onchange={(event) => {
    updateAttachments([...files, ...Array.from(event.currentTarget.files ?? [])], retained);
    event.currentTarget.value = "";
  }} />
  <div class="flex h-10 shrink-0 items-center justify-between gap-2 bg-background px-3">
    <Button variant="ghost" size="icon-sm" aria-label="Close compose" title="Close compose" onclick={() => ondiscard?.()}><X /></Button>
    <Button size="sm" disabled={!canSubmit} aria-keyshortcuts="Meta+Enter Control+Enter" title={disabledReason || "Send (⌘/Ctrl+Enter)"} onclick={send}><Send /> Send</Button>
  </div>

  <div class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto flex min-h-full w-full max-w-4xl flex-col p-3 sm:p-5">
      <header class="grid gap-4 px-6 pt-6">
        <div class="relative">
          <label class="sr-only" for="compose-subject">Subject</label>
          <Input
            id="compose-subject"
            bind:ref={subjectInput}
            bind:value={subject}
            class={`${fieldClass} h-auto px-0 py-1 text-2xl font-semibold tracking-tight md:text-2xl`}
            type="text"
            autocomplete="off"
            placeholder=""
            aria-invalid={errorField === "subject"}
            aria-describedby={errorField === "subject" ? "compose-error" : undefined}
            disabled={fieldsDisabled}
          />
          {#if !subject}
            <div
              class="pointer-events-none absolute inset-y-0 left-0 flex items-center gap-2 text-2xl font-semibold tracking-tight text-muted-foreground"
              aria-hidden="true"
            >
              Subject
              <Pencil class="size-5" aria-hidden="true" />
            </div>
          {/if}
        </div>
        <div class="grid gap-1 text-sm">
          {#if fromLabel || fromOptions.length}
            <div class="grid min-h-8 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
              <span class="text-muted-foreground">From:</span>
              {#if onfromchange && fromOptions.some((option) => option.id !== mailboxId) && ready && !session.id && !files.length && !forwardMessageId}
                <Select.Root type="single" value={mailboxId} onValueChange={(id) => {
                  if (id === mailboxId || !fromOptions.some((option) => option.id === id)) return;
                  finished = true;
                  sessions.delete(key);
                  onfromchange?.(id, composeFields());
                }}>
                  <Select.Trigger size="sm" aria-label="From address" class="h-8 w-fit max-w-full border-0 bg-transparent px-0 shadow-none dark:bg-transparent">
                    <span class="truncate">{fromLabel || "Choose an address"}</span>
                  </Select.Trigger>
                  <Select.Content>
                    {#each fromOptions as option (option.id)}
                      <Select.Item value={option.id} label={option.email}>{option.email}</Select.Item>
                    {/each}
                  </Select.Content>
                </Select.Root>
              {:else}
                <span class="flex min-h-8 min-w-0 items-center break-all">{fromLabel}</span>
              {/if}
            </div>
          {/if}
          <div class="grid min-h-8 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
            <label class="text-muted-foreground" for="compose-to">To:</label>
            <RecipientField
              id="compose-to"
              bind:value={to}
              bind:inputRef={toInput}
              {correspondents}
              placeholder="name@example.com, another@example.com"
              disabled={fieldsDisabled}
              invalid={errorField === "to"}
              describedBy={errorField === "to" ? "compose-error" : undefined}
            />
          </div>
          {#if supportsCcBcc}
            <div class="grid min-h-8 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
              <label class="text-muted-foreground" for="compose-cc">Cc:</label>
              <RecipientField
                id="compose-cc"
                bind:value={copies.cc}
                {correspondents}
                placeholder="name@example.com"
                disabled={fieldsDisabled}
                invalid={errorField === "cc"}
                describedBy={errorField === "cc" ? "compose-error" : undefined}
              />
            </div>
            <div class="grid min-h-8 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
              <label class="text-muted-foreground" for="compose-bcc">Bcc:</label>
              <RecipientField
                id="compose-bcc"
                bind:value={copies.bcc}
                {correspondents}
                placeholder="name@example.com"
                disabled={fieldsDisabled}
                invalid={errorField === "bcc"}
                describedBy={errorField === "bcc" ? "compose-error" : undefined}
              />
            </div>
          {/if}
        </div>
        {#if files.length || retained.length}
          <ul aria-label="Attachments" class="flex flex-wrap gap-2 text-sm">
            {#each retained as file (file.id)}
              <li class="flex items-center gap-1 rounded-md border px-2 py-1">
                {file.name}<Button variant="ghost" size="icon-sm" disabled={fieldsDisabled} aria-label={`Remove ${file.name}`} onclick={() => updateAttachments(files, retained.filter((item) => item !== file))}><X /></Button>
              </li>
            {/each}
            {#each files as file, index}
              <li class="flex items-center gap-1 rounded-md border px-2 py-1">
                {file.name}<Button variant="ghost" size="icon-sm" disabled={fieldsDisabled} aria-label={`Remove ${file.name}`} onclick={() => updateAttachments(files.filter((_, i) => index !== i), retained)}><X /></Button>
              </li>
            {/each}
          </ul>
        {/if}
        {#if forwardMessageId && !ready && !error}
          <p role="status" class="text-sm text-muted-foreground">Loading attachments…</p>
        {/if}
        {#if error && !ready && forwardMessageId}
          <Button variant="outline" size="sm" class="w-fit" onclick={() => { error = ""; void retryLoad?.(); }}>Retry loading attachments</Button>
        {/if}
        {#if error || disabledReason}
          <p id="compose-error" class:text-destructive={!!error} class:text-muted-foreground={!error} class="text-sm" role="status">
            {error || disabledReason}
          </p>
        {/if}
      </header>
      <section aria-label="Message body" class="flex flex-1 flex-col px-6 py-7">
        {#if ready && richText && editable}
          <RichComposeBody bind:this={richBody} initialText={body} initialHtml={html} disabled={fieldsDisabled}
            invalid={errorField === "body"} oninitialtext={(text) => { body = text; original.body = text; }} onattach={() => fileInput.click()}
            onchange={(text, formatted) => { body = text; html = formatted; }} />
        {:else}
          <Card.Root class="flex-1 gap-0 py-0">
            <Card.Header class="border-b border-border bg-muted/35 px-3 py-2 [.border-b]:pb-2">
              <div role="group" aria-label="Message tools" class="flex flex-wrap items-center gap-1">
                <Button variant="ghost" size="icon-sm" disabled={fieldsDisabled} aria-label="Attach files" title="Attach files" onclick={() => fileInput.click()}><Paperclip /></Button>
                <Button variant="ghost" size="icon-sm" disabled={fieldsDisabled} aria-label="Bulleted list" title="Bulleted list" onmousedown={(event) => event.preventDefault()} onclick={() => insertBodyText("bullet")}><List /></Button>
                <Button variant="ghost" size="icon-sm" disabled={fieldsDisabled} aria-label="Numbered list" title="Numbered list" onmousedown={(event) => event.preventDefault()} onclick={() => insertBodyText("numbered")}><ListOrdered /></Button>
                <Button variant="ghost" size="icon-sm" disabled={fieldsDisabled} aria-label="Quote" title="Quote" onmousedown={(event) => event.preventDefault()} onclick={() => insertBodyText("quote")}><Quote /></Button>
                <Button variant="ghost" size="icon-sm" disabled={fieldsDisabled} aria-label="Insert link" title="Insert link" onmousedown={(event) => event.preventDefault()} onclick={() => insertBodyText("link")}><Link /></Button>
              </div>
            </Card.Header>
            <Card.Content class="flex-1 px-4 py-3">
              <label class="sr-only" for="compose-body">Message</label>
              {#if replyQuote}
              <Textarea
                id="compose-body"
                bind:ref={bodyInput}
                value={replyQuote.reply}
                oninput={(event) => updateReplyQuote(event.currentTarget.value, replyQuote!.intro, replyQuote!.text)}
                class="min-h-14 resize-none border-0 bg-transparent px-0 py-0 text-sm leading-7 shadow-none focus-visible:ring-0 dark:bg-transparent [field-sizing:content]"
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
                  class="min-h-7 w-full resize-none border-0 bg-transparent px-0 py-0 text-sm leading-7 text-muted-foreground shadow-none focus-visible:ring-0 dark:bg-transparent [field-sizing:content]"
                  disabled={fieldsDisabled}
                ></Textarea>
              </div>
              {:else}
              <Textarea
                id="compose-body"
                bind:ref={bodyInput}
                bind:value={body}
                class="min-h-[240px] flex-1 resize-none border-0 bg-transparent px-0 py-0 text-sm leading-7 shadow-none focus-visible:ring-0 dark:bg-transparent"
                placeholder="Write your message…"
                aria-invalid={errorField === "body"}
                aria-describedby={errorField === "body" ? "compose-error" : undefined}
                disabled={fieldsDisabled}
              ></Textarea>
              {/if}
            </Card.Content>
          </Card.Root>
        {/if}
      </section>
    </div>
  </div>
</div>
