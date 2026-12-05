<script lang="ts">
  import { timeZonePreference } from "$lib/settings/time-zone.svelte";
  import { onMount } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { request } from "$lib/api";
  import * as Avatar from "$lib/components/ui/avatar";
  import { senderColorClass } from "./sender-colors";
  import { formatReceived, senderInitials } from "./types";
  import { Button } from "$lib/components/ui/button";
  import { privacySettings } from "$lib/settings/privacy.svelte";
  import { readingSettings } from "$lib/settings/reading.svelte";
  import { attachmentsPath } from "$lib/mail-attachments";
  import MessageAttachments from "./MessageAttachments.svelte";
  import PlainMessageBody from "./PlainMessageBody.svelte";
  import EmailBody from "./EmailBody.svelte";
  import { htmlToText } from "./html-to-text";

  type RelatedMessage = { id: string; sender: string; subject: string; preview: string; receivedAt: string };
  type Body = { hasAttachments?: boolean; body?: string; html?: string; preview?: string };

  let { mailboxId, messageId, textScale }: { mailboxId: string; messageId: string; textScale: number } = $props();
  const path = $derived(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages`);
  let conversation = $state<Promise<RelatedMessage[]> | null>(null);
  const bodies = new SvelteMap<string, Promise<{ message: Body }>>();

  function loadConversation() {
    conversation = request<{ messages: RelatedMessage[] }>(`${path}/${encodeURIComponent(messageId)}/conversation`)
      .then(({ messages }) => messages.filter(({ id }) => id !== messageId)
        .sort((a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt)))
      .then((messages) => {
        for (const message of messages) if (!bodies.has(message.id)) loadBody(message.id);
        return messages;
      });
  }

  function loadBody(id: string) {
    bodies.set(id, request<{ message: Body }>(`${path}/${encodeURIComponent(id)}`));
  }

  onMount(loadConversation);
</script>

{#if conversation}
  {#await conversation then messages}
    {#if messages.length}
      <section aria-label="Other messages in this conversation" class="mx-6 mb-6 space-y-3">
        {#each messages as related (related.id)}
          {@const body = bodies.get(related.id)}
          <article class="rounded-lg border bg-card text-card-foreground">
            <header class="space-y-4 px-6 pt-6">
              <h3 class="break-words text-xl font-semibold tracking-tight">{related.subject}</h3>
              <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Avatar.Root aria-hidden="true">
                  <Avatar.Fallback class={senderColorClass(related.sender)}>{senderInitials(related.sender)}</Avatar.Fallback>
                </Avatar.Root>
                <p class="min-w-0 flex-1 break-words font-semibold">{related.sender}</p>
                {#if Number.isFinite(Date.parse(related.receivedAt))}
                  <time class="shrink-0 text-xs text-muted-foreground" datetime={related.receivedAt}>
                    {formatReceived(new Date(related.receivedAt), timeZonePreference.timeZone)}
                  </time>
                {/if}
              </div>
            </header>
            {#if body}
              <div class="px-6 py-7">
                {#await body}
                  <p class="text-sm text-muted-foreground" role="status">Loading message…</p>
                {:then { message }}
                  {#if message.html && !readingSettings.plainText}
                    <EmailBody attachmentPath={attachmentsPath(mailboxId, related.id)} html={message.html} {textScale} autoLoadImages={privacySettings.remoteImages === "proxy"} />
                  {:else}
                    <PlainMessageBody text={message.body ?? (message.html ? htmlToText(message.html, true) : message.preview ?? "")} {textScale} />
                  {/if}
                  {#if message.hasAttachments}
                    <MessageAttachments {mailboxId} messageId={related.id} />
                  {/if}
                {:catch}
                  <p class="mb-2 text-sm text-muted-foreground" role="status">Could not load this message.</p>
                  <Button variant="outline" size="sm" onclick={() => loadBody(related.id)}>Retry</Button>
                {/await}
              </div>
            {/if}
          </article>
        {/each}
      </section>
    {/if}
  {:catch}
    <div class="mx-6 mb-6">
      <p class="mb-2 text-sm text-muted-foreground" role="status">Could not load the conversation.</p>
      <Button variant="outline" size="sm" onclick={loadConversation}>Retry</Button>
    </div>
  {/await}
{/if}
