<script lang="ts">
  import { Collapsible } from "bits-ui";
  import { prefersReducedMotion } from "svelte/motion";
  import { slide } from "svelte/transition";

  let { children, ...rest }: Omit<Collapsible.ContentProps, "child" | "forceMount"> = $props();
</script>

<Collapsible.Content {...rest} forceMount>
  {#snippet child({ props, open })}
    {#if open}
      <div {...props} transition:slide={{ duration: prefersReducedMotion.current ? 0 : 180 }}>
        {@render children?.()}
      </div>
    {/if}
  {/snippet}
</Collapsible.Content>
