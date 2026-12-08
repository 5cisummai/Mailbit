<script lang="ts">
  import { emailTextParts } from "$lib/email-links";
  import { openEmailLink } from "$lib/open-email-link";

  let linkError = $state("");

  let { text, textScale }: { text: string; textScale: number } = $props();

  function quoteBlocks(text: string) {
    const blocks: { quoted: boolean; lines: string[] }[] = [];
    for (const line of text.split(/\r?\n/)) {
      const quoted = line.startsWith(">");
      const previous = blocks.at(-1);
      const content = quoted ? line.replace(/^> ?/, "") : line;
      if (previous?.quoted === quoted) previous.lines.push(content);
      else blocks.push({ quoted, lines: [content] });
    }
    return blocks;
  }

</script>

<div class="whitespace-pre-wrap break-words leading-7" style:font-size={`${16 * textScale}px`}>
  {#each quoteBlocks(text) as block}
    {#if block.quoted}
      <blockquote class="border-l-2 border-primary/35 pl-3 text-muted-foreground">{@render linkedText(block.lines.join("\n"))}</blockquote>
    {:else}
      <div>{@render linkedText(block.lines.join("\n"))}</div>
    {/if}
  {/each}
</div>

{#snippet linkedText(value: string)}
  {#each emailTextParts(value) as part}
    {#if part.url}
      {@const url = part.url}
      <a href={url} class="text-primary underline" onclick={(event) => {
        event.preventDefault();
        linkError = "";
        void openEmailLink(url).catch(() => { linkError = "Could not open link."; });
      }}>{part.text}</a>
    {:else}{part.text}{/if}
  {/each}
{/snippet}

{#if linkError}<p role="status" class="text-sm text-destructive">{linkError}</p>{/if}
