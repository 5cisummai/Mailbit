<script lang="ts">
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { Paperclip } from "@lucide/svelte";
  import { attachmentsPath, fetchAttachment, messageAttachments, type MailAttachment } from "$lib/mail-attachments";
  import { openEmailLink } from "$lib/open-email-link";

  let { mailboxId, messageId, reusableAttachments = true }: { mailboxId: string; messageId: string; reusableAttachments?: boolean } = $props();
  let files = $state<MailAttachment[]>([]);
  let error = $state("");
  let active = $state<string | null>(null);
  let download = $state.raw<AbortController>();
  const path = $derived(attachmentsPath(mailboxId, messageId));

  $effect(() => {
    const controller = new AbortController();
    const endpoint = path;
    files = [];
    error = "";
    void messageAttachments(endpoint, controller.signal, reusableAttachments).then((attachments) => {
      if (!controller.signal.aborted) files = attachments.filter((file) => file.kind !== "inline");
    }).catch(() => {
      if (!controller.signal.aborted) error = "Could not load attachments.";
    });
    return () => {
      controller.abort();
      download?.abort();
    };
  });

  async function activate(file: MailAttachment) {
    if (active) return;
    const endpoint = path;
    const reusable = reusableAttachments;
    active = file.id;
    error = "";
    try {
      if (file.kind === "provider") {
        if (!file.providerUrl) throw new Error("Open the original message in Outlook.");
        await openEmailLink(file.providerUrl);
        return;
      }
      const name = file.name.replace(/[\\/\u0000-\u001f\u007f]/g, "_") || "Attachment";
      const controller = new AbortController();
      download = controller;
      if (isTauri()) {
        const id = await invoke<string | null>("begin_attachment_save", { name });
        if (!id) return;
        try {
          const response = await fetchAttachment(endpoint, file, controller.signal, reusable);
          if (!response.body) throw new Error("The attachment data is unavailable.");
          const reader = response.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            for (let offset = 0; offset < value.length; offset += 64 * 1024) {
              controller.signal.throwIfAborted();
              await invoke("write_attachment_chunk", { id, bytes: Array.from(value.subarray(offset, offset + 64 * 1024)) });
            }
          }
          controller.signal.throwIfAborted();
          await invoke("finish_attachment_save", { id, completed: true });
        } catch (cause) {
          controller.abort();
          await invoke("finish_attachment_save", { id, completed: false }).catch(() => {});
          throw cause;
        }
      } else {
        const response = await fetchAttachment(endpoint, file, controller.signal, reusable);
        const url = URL.createObjectURL(await response.blob());
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = name;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Could not open the attachment.";
    } finally {
      active = null;
      download = undefined;
    }
  }
</script>

{#if files.length}
  <ul aria-label="Attachments" class="mt-4 flex flex-wrap gap-2">
    {#each files as file (file.id)}
      <li>
        <button type="button" disabled={active !== null} onclick={() => activate(file)} class="inline-flex items-center gap-2 rounded-md border px-2 py-1 text-sm">
          <Paperclip size={14} aria-hidden="true" />
          <span>{file.name}</span>
          {#if active === file.id}<span>Opening…</span>
          {:else if file.kind === "provider"}<span>Open in Outlook</span>
          {:else if file.size > 0}<span class="text-muted-foreground">{Math.ceil(file.size / 1024)} KB</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
{/if}
{#if error}<p role="status" class="mt-2 text-sm text-destructive">{error}</p>{/if}

{#if active && download}
  <button type="button" class="mt-2 text-sm underline" onclick={() => download?.abort()}>Cancel download</button>
{/if}
