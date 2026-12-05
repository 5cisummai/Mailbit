<script lang="ts">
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

<div class="whitespace-pre-wrap break-words leading-7" style:font-size={`${14 * textScale}px`}>
  {#each quoteBlocks(text) as block}
    {#if block.quoted}
      <blockquote class="border-l-2 border-primary/35 pl-3 text-muted-foreground">{block.lines.join("\n")}</blockquote>
    {:else}
      <div>{block.lines.join("\n")}</div>
    {/if}
  {/each}
</div>
