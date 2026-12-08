<script lang="ts">
  import { Streamdown } from "streamdown-svelte";

  let { text, streaming = false }: { text: string; streaming?: boolean } = $props();
</script>

<div class="min-w-0 max-w-full text-base leading-relaxed break-words">
  <Streamdown
    content={text}
    mode={streaming ? "streaming" : "static"}
    skipHtml
    disallowedElements={["img"]}
    urlTransform={(url, key) => key === "href" && /^(https?:\/\/|mailto:)/i.test(url) ? url : null}
    shikiTheme={["github-light", "github-dark"]}
  />
</div>
