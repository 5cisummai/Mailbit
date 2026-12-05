<script lang="ts">
  import type { Component, Snippet } from "svelte";

  let { icon: Icon, title, description, class: className = "", announce = false, children }: {
    icon: Component<{ size?: number; strokeWidth?: number }>;
    title: string;
    description?: string;
    class?: string;
    announce?: boolean;
    children?: Snippet;
  } = $props();
</script>

<div class={["flex flex-col items-center justify-center px-6 text-center", className]}>
  <div class="mb-4 flex items-center justify-center text-border [filter:drop-shadow(0_1px_0_var(--background))_drop-shadow(0_-1px_0_color-mix(in_oklab,var(--muted-foreground)_45%,transparent))]" aria-hidden="true">
    <Icon size={56} strokeWidth={1.25} />
  </div>
  <div aria-live={announce ? "polite" : undefined}>
    <p class="text-sm font-medium text-foreground">{title}</p>
    {#if description}
      <p class="mt-1 max-w-56 text-sm text-muted-foreground">{description}</p>
    {/if}
  </div>
  {@render children?.()}
</div>
