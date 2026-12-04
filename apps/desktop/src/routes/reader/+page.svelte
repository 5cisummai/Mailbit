<script lang="ts">
  import { onMount } from "svelte";
  import { isTauri } from "@tauri-apps/api/core";
  import { emitTo, once } from "@tauri-apps/api/event";
  import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
  import { MailWarning } from "@lucide/svelte";
  import { hasSession, request, restoreReaderSession } from "$lib/api";
  import MailEmptyState from "$lib/components/mail/MailEmptyState.svelte";
  import MailViewer from "$lib/components/mail/MailViewer.svelte";
  import { isMailFolderId, mailFolders } from "$lib/components/mail/folders";
  import type { MailLabel, Message } from "$lib/components/mail/types";
  import type { CategoryDefinition } from "$lib/settings/categorization";

  let message = $state<Message>();
  let labels = $state<MailLabel[]>([]);
  let categories = $state<CategoryDefinition[]>([]);
  let mailboxId = $state("");
  let folderLabel = $state("Mail");
  let error = $state("");

  async function connect(signal: AbortSignal) {
    if (!isTauri()) {
      window.opener = null;
      return;
    }
    const { label } = getCurrentWebviewWindow();
    if (!label.startsWith("reader-") || hasSession()) return;
    const session = Promise.withResolvers<string>();
    const unlisten = await once<string>("mailbit-reader-session", ({ payload }) => session.resolve(payload));
    const timeout = setTimeout(() => session.reject(new Error("Open the message again from your mailbox.")), 8000);
    const abort = () => session.reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    try {
      if (signal.aborted) return;
      await Promise.all([emitTo("main", `${label}-ready`), session.promise]);
      restoreReaderSession(await session.promise);
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      unlisten();
    }
  }

  onMount(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void load(signal);
    return () => controller.abort();
  });

  async function load(signal: AbortSignal) {
    try {
      const params = new URLSearchParams(location.search);
      const mailbox = params.get("mailbox");
      const id = params.get("message");
      const folder = params.get("folder") ?? "";
      const view = params.get("view") ?? "1";
      if (!mailbox || !id || !/^\d+$/.test(view)) throw new Error("The message link is incomplete.");
      await connect(signal);
      if (signal.aborted) return;
      if (!hasSession()) throw new Error("Sign in from the main Mailbit window.");
      mailboxId = mailbox;
      if (isMailFolderId(folder)) folderLabel = mailFolders[folder].label;
      const path = `/v1/mailboxes/${encodeURIComponent(mailbox)}`;
      const { message: result, taxonomy } = await request<{
        message: Omit<Message, "receivedAt"> & { receivedAt: string };
        taxonomy: { categories: CategoryDefinition[] } | null;
      }>(
        `${path}/messages/${encodeURIComponent(id)}?view=${view}`, { signal },
      );
      if (signal.aborted) return;
      categories = taxonomy?.categories ?? [];
      message = { ...result, receivedAt: new Date(result.receivedAt) };
      const response = await request<{ labels: MailLabel[] }>(`${path}/labels`, { signal }).catch(() => null);
      if (!signal.aborted && response) labels = response.labels;
    } catch (cause) {
      if (!signal.aborted) error = cause instanceof Error ? cause.message : "Try opening the message again.";
    }
  }
</script>

<svelte:head><title>{message?.subject || "Mailbit Message"}</title></svelte:head>

<main class="h-dvh overflow-hidden bg-background">
  {#if message}
    <MailViewer {message} messageId={message.id} {mailboxId} {folderLabel} {labels} {categories} readerOnly />
  {:else if error}
    <MailEmptyState icon={MailWarning} title="Could not open message" description={error} class="h-full" announce />
  {:else}
    <p class="grid h-full place-items-center text-sm text-muted-foreground" role="status">Loading message…</p>
  {/if}
</main>
