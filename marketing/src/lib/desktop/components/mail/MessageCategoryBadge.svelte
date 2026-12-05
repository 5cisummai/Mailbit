<script lang="ts">
  import { Badge } from "#lib/desktop/components/ui/badge";
  import type { CategoryDefinition } from "#lib/desktop/settings/categorization";
  import { messageCategoryLabel } from "./types";

  let { category, categories, fallback }: {
    category?: string;
    categories: CategoryDefinition[];
    fallback?: string;
  } = $props();

  const colors = [
    "bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
    "bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200",
    "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
    "bg-violet-50 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  ];
  const label = $derived(messageCategoryLabel(category, categories));
  const color = $derived(colors[categories.findIndex((item) => item.id === category) % colors.length]);
</script>

{#if label}
  <Badge class={["border-0", color]}>{label}</Badge>
{:else if fallback}
  <Badge variant="secondary">{fallback}</Badge>
{/if}
