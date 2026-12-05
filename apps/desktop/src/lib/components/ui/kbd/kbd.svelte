<script lang="ts">
  import { cn } from "$lib/utils";
  import type { HTMLAttributes } from "svelte/elements";

  let { class: className, children, ...restProps }: HTMLAttributes<HTMLElement> = $props();
</script>

<kbd data-slot="kbd" class={cn("bg-muted text-muted-foreground pointer-events-none inline-flex h-5 min-w-5 items-center justify-center rounded px-1 font-sans text-xs font-medium select-none", className)} {...restProps}>
  {@render children?.()}
</kbd>
