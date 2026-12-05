<script lang="ts">
  import { request } from "$lib/api";
  import { Paperclip } from "@lucide/svelte";
  import { attachmentsPath, messageAttachments, type MailAttachment } from "$lib/mail-attachments";

  let { mailboxId, messageId, draft = false, names = [] }: { mailboxId?: string; messageId: string; draft?: boolean; names?: string[] } = $props();
  let files = $state<MailAttachment[]>([]);
  const chips = $derived(files.length ? files : names.map((name, index) => ({ id: String(index), name, size: 0 })));

  function loadOnSight(node: HTMLElement) {
    const mailbox = mailboxId;
    if (!mailbox) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      const pending = draft
        ? request<{ attachments: MailAttachment[] }>(
            `/v1/mailboxes/${encodeURIComponent(mailbox)}/drafts/${encodeURIComponent(messageId)}`,
            { signal: controller.signal },
          ).then(({ attachments }) => attachments)
        : messageAttachments(attachmentsPath(mailbox, messageId), controller.signal);
      void pending.then((attachments) => {
        if (!controller.signal.aborted) files = attachments.filter(({ kind }) => kind !== "inline");
      }).catch(() => {});
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }
</script>

<span class="block min-h-px min-w-0" {@attach loadOnSight}>
  {#if chips.length}
    <span class="mt-1 flex min-w-0 flex-wrap items-center gap-1">
      {#each chips.slice(0, 2) as file (file.id)}
        <span class="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-xs font-normal" title={file.name}>
          <Paperclip size={12} class="shrink-0" aria-hidden="true" />
          <span class="truncate">{file.name}</span>
          {#if file.size > 0}<span class="shrink-0 text-muted-foreground">{Math.ceil(file.size / 1024)} KB</span>{/if}
        </span>
      {/each}
      {#if chips.length > 2}<span class="text-xs text-muted-foreground">+{chips.length - 2} more</span>{/if}
    </span>
  {/if}
</span>
